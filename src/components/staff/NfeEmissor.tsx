"use client";

import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { formatCep } from "@/lib/account/documents";
import type { NotaNfe } from "@/lib/nfe/db";
import { FRETES, type Frete, MODELOS, type Modelo, ORIGENS, PAGAMENTOS, type TipoPagamento } from "@/lib/nfe/nfe";
import type { ProdutoNfe } from "@/lib/nfe/planilha";
import { centavos, type Tomador } from "@/lib/nfse/dps";

const CLIENTE = { doc: "", nome: "", ie: "", cep: "", logradouro: "", numero: "", complemento: "", bairro: "", cMun: "", xMun: "", uf: "", email: "", fone: "" };
type Cliente = typeof CLIENTE;
type Linha = { id: number; produto: ProdutoNfe | null; quantidade: string; valor: string };
let ultimaLinha = 0;
/** Cada linha tem id próprio: tirar uma do meio não passa a busca de uma para outra. */
const novaLinha = (): Linha => ({ id: ++ultimaLinha, produto: null, quantidade: "1", valor: "" });

const brl = (c: number) => (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dataHora = (iso: string) => new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
const STATUS: Record<string, string> = { autorizada: "Autorizada", cancelada: "Cancelada", incerta: "Conferir na SEFAZ", enviando: "Enviando", denegada: "Denegada" };

async function pedirJson<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, { cache: "no-store", ...init });
  return (await r.json()) as T;
}

/** Endereço pelo CEP (ViaCEP): a NF-e precisa do código IBGE, do nome da cidade e da UF. */
async function enderecoPorCep(cep: string) {
  const r = await fetch(`https://viacep.com.br/ws/${cep.replace(/\D/g, "")}/json/`).catch(() => null);
  const j = r?.ok ? ((await r.json().catch(() => null)) as { erro?: unknown; logradouro?: string; bairro?: string; localidade?: string; uf?: string; ibge?: string } | null) : null;
  return j && !j.erro && j.ibge ? j : null;
}

export function NfeEmissor({ ambiente }: { ambiente: 1 | 2 }) {
  const [notas, setNotas] = useState<NotaNfe[]>([]);
  const [modelo, setModelo] = useState<Modelo>(65);
  const [itens, setItens] = useState<Linha[]>(() => [novaLinha()]);
  const [comCliente, setComCliente] = useState(false);
  const [cli, setCli] = useState<Cliente>(CLIENTE);
  const [pagamento, setPagamento] = useState<TipoPagamento>("17");
  const [frete, setFrete] = useState<Frete>("9");
  const [internet, setInternet] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [cepInfo, setCepInfo] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [erros, setErros] = useState<string[]>([]);
  const [ok, setOk] = useState<{ chave: string; numero: number } | null>(null);
  const [aberto, setAberto] = useState<{ chave: string; tipo: "cancelar" | "cce" } | null>(null);
  const buscado = useRef("");

  const recarregar = useCallback(async () => {
    const j = await pedirJson<{ notas?: NotaNfe[] }>("/api/equipe/nfe").catch(() => ({ notas: [] }));
    setNotas(j.notas ?? []);
  }, []);
  useEffect(() => {
    let ativo = true;
    pedirJson<{ notas?: NotaNfe[] }>("/api/equipe/nfe").then((j) => ativo && setNotas(j.notas ?? [])).catch(() => undefined);
    return () => { ativo = false; };
  }, []);

  const precisaCliente = modelo === 55 || comCliente;
  const linhas = itens.map((i) => ({ q: Number(i.quantidade), v: centavos(i.valor) }));
  const total = linhas.reduce((t, l) => t + (Number.isInteger(l.q) && l.v ? l.q * l.v : 0), 0);

  function trocarModelo(m: Modelo) {
    setModelo(m);
    if (m === 65) setFrete("9");
    if (m === 65 && pagamento === "90") setPagamento("17");
  }

  const mudaItem = (i: number, mudanca: Partial<Linha>) => setItens((l) => l.map((it, k) => (k === i ? { ...it, ...mudanca } : it)));

  async function trocarCep(bruto: string, preencher = true) {
    const cep = formatCep(bruto);
    setCli((c) => ({ ...c, cep }));
    setCepInfo(null);
    if (cep.length !== 9) return;
    setCepInfo("Buscando endereço…");
    const e = await enderecoPorCep(cep);
    if (!e) return setCepInfo("CEP não encontrado: confira.");
    setCepInfo(`${e.localidade}/${e.uf}`);
    // CEP geral da cidade vem sem rua/bairro: não apaga o que já foi digitado.
    setCli((c) => (c.cep === cep ? { ...c, cMun: e.ibge!, xMun: e.localidade ?? "", uf: e.uf ?? "", logradouro: preencher ? e.logradouro || c.logradouro : c.logradouro, bairro: preencher ? e.bairro || c.bairro : c.bairro } : c));
  }

  /** CPF/CNPJ completo: busca no histórico de notas e, se for CNPJ, na Receita (mesma busca do emissor de NFS-e). */
  async function trocarDoc(bruto: string) {
    setCli((c) => ({ ...c, doc: bruto }));
    const doc = bruto.replace(/\D/g, "");
    if ((doc.length !== 11 && doc.length !== 14) || buscado.current === doc) return;
    buscado.current = doc;
    setAviso("Buscando dados…");
    const j = await pedirJson<{ origem: string | null; tomador: Tomador | null }>(`/api/equipe/nfse/tomador?doc=${doc}`).catch(() => ({ origem: null, tomador: null }));
    if (!j.tomador) return setAviso(doc.length === 11 ? "CPF novo: preencha os dados." : "CNPJ não encontrado: preencha os dados.");
    const t = j.tomador;
    setCli((c) => (c.doc.replace(/\D/g, "") === doc ? { ...c, nome: t.nome ?? "", email: t.email ?? "", fone: t.fone ?? "", logradouro: t.logradouro ?? "", numero: t.numero ?? "", complemento: t.complemento ?? "", bairro: t.bairro ?? "" } : c));
    setAviso(j.origem === "receita" ? "Dados da Receita Federal. Confira antes de emitir." : "Cliente de nota anterior. Confira antes de emitir.");
    if (t.cep) void trocarCep(t.cep, false);
  }

  async function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErros([]);
    setOk(null);
    const ruins = linhas.flatMap((l, i) =>
      !itens[i].produto ? [`Produto ${i + 1}: escolha o produto pelo código ou nome.`]
      : itens[i].produto!.problema ? [`Produto ${i + 1}: ${itens[i].produto!.problema}. Corrija no cadastro e envie a planilha de novo.`]
      : !Number.isInteger(l.q) || l.q <= 0 || !l.v ? [`Produto ${i + 1}: confira quantidade e valor (ex.: 39,90).`] : []);
    if (ruins.length) return setErros(ruins);
    if (ambiente === 1 && !window.confirm(`Emitir ${MODELOS[modelo]} DE VERDADE de ${brl(total)}${precisaCliente && cli.nome ? ` para ${cli.nome}` : ""}?`)) return;

    const dest = precisaCliente ? { ...Object.fromEntries(Object.entries(cli).map(([k, v]) => [k, v.trim() || undefined])), doc: cli.doc.replace(/\D/g, "") } : undefined;
    const corpo = {
      modelo, pagamento, frete, internet: modelo === 55 && internet, dest,
      itens: itens.map((i, k) => ({ codigo: i.produto?.codigo ?? "", quantidade: linhas[k].q, valorUnitCentavos: linhas[k].v })),
    };
    setEnviando(true);
    try {
      const j = await pedirJson<{ ok: true; chave: string; numero: number } | { ok: false; erros: string[] }>("/api/equipe/nfe", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo),
      });
      if (j.ok) {
        setOk({ chave: j.chave, numero: j.numero });
        setItens([novaLinha()]);
        setCli(CLIENTE);
        setAviso(null);
        setCepInfo(null);
        buscado.current = "";
      } else setErros(j.erros);
    } catch {
      setErros(["Sem resposta do servidor. Confira a lista antes de tentar de novo."]);
    } finally {
      setEnviando(false);
      void recarregar();
    }
  }

  async function conferir(chave: string) {
    const j = await pedirJson<{ ok: boolean; erros?: string[] }>(`/api/equipe/nfe/${chave}/evento`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tipo: "conferir" }),
    }).catch(() => ({ ok: false, erros: ["Sem resposta do servidor."] }));
    if (!j.ok) window.alert((j.erros ?? []).join("\n"));
    void recarregar();
  }

  const campo = (k: keyof Cliente, rotulo: string, extra?: React.InputHTMLAttributes<HTMLInputElement>) => (
    <label className="qe-field"><span>{rotulo}</span><input onChange={(e) => setCli({ ...cli, [k]: e.target.value })} value={cli[k]} {...extra} /></label>
  );
  const digitos = cli.doc.replace(/\D/g, "");

  return (
    <div className="qe-layout nf-layout">
      <form className="qe-card nf-form" onSubmit={enviar}>
        <h2>Nova nota</h2>

        <div className="nf-opcoes nfe-modelos" role="group" aria-label="Tipo de nota">
          {([[65, "Venda no balcão, consumidor final"], [55, "Entrega, site ou empresa"]] as const).map(([m, dica]) => (
            <button aria-pressed={modelo === m} key={m} onClick={() => trocarModelo(m)} type="button">{MODELOS[m]}<small>{dica}</small></button>
          ))}
        </div>

        <fieldset className="nf-cliente">
          <legend>Produtos</legend>
          {itens.map((it, i) => (
            <ItemProduto
              key={it.id}
              linha={it}
              numero={i + 1}
              onMuda={(m) => mudaItem(i, m)}
              onTira={itens.length > 1 ? () => setItens((l) => l.filter((_, k) => k !== i)) : undefined}
            />
          ))}
          <div className="nfe-total">
            <button className="qe-btn-text" onClick={() => setItens((l) => [...l, novaLinha()])} type="button">+ Produto</button>
            <b>Total {brl(total)}</b>
          </div>
        </fieldset>

        <fieldset className="nf-cliente">
          <legend>Cliente</legend>
          {modelo === 65 ? (
            <label className="nfe-check"><input checked={comCliente} onChange={(e) => setComCliente(e.target.checked)} type="checkbox" /> CPF/CNPJ na nota</label>
          ) : null}
          {precisaCliente ? (
            <div className="nf-campos">
              <label className="qe-field"><span>CPF ou CNPJ</span><input inputMode="numeric" onChange={(e) => void trocarDoc(e.target.value)} placeholder="CNPJ completo preenche os dados da empresa" required value={cli.doc} /></label>
              {aviso ? <p className="qe-warn">{aviso}</p> : null}
              {campo("nome", digitos.length === 14 ? "Razão social" : "Nome", { required: modelo === 55 })}
              {modelo === 55 ? (
                <>
                  <div className="qe-grid-3">
                    <label className="qe-field">
                      <span>CEP</span>
                      <input inputMode="numeric" onChange={(e) => void trocarCep(e.target.value)} placeholder="00000-000" required value={cli.cep} />
                      {cepInfo ? <small className="qe-fhint">{cepInfo}</small> : null}
                    </label>
                    {campo("numero", "Número", { required: true })}
                    {campo("complemento", "Complemento")}
                  </div>
                  {campo("logradouro", "Rua", { required: true })}
                  <div className="qe-grid-3">
                    {campo("bairro", "Bairro", { required: true })}
                    {campo("fone", "Telefone", { inputMode: "tel" })}
                    {digitos.length === 14 ? campo("ie", "Inscrição estadual", { inputMode: "numeric", title: "Só se a empresa for contribuinte do ICMS. Em branco: consumidor final." }) : null}
                  </div>
                  {campo("email", "E-mail", { type: "email" })}
                </>
              ) : null}
            </div>
          ) : <p className="qe-hint">Consumidor não identificado.</p>}
        </fieldset>

        <div className="nf-linha">
          <label className="qe-field"><span>Pagamento</span>
            <select onChange={(e) => setPagamento(e.target.value as TipoPagamento)} value={pagamento}>
              {Object.entries(PAGAMENTOS).filter(([k]) => modelo === 55 || k !== "90").map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          {modelo === 55 ? (
            <label className="qe-field"><span>Frete</span>
              <select onChange={(e) => setFrete(e.target.value as Frete)} value={frete}>
                {Object.entries(FRETES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
          ) : null}
        </div>
        {modelo === 55 ? <label className="nfe-check"><input checked={internet} onChange={(e) => setInternet(e.target.checked)} type="checkbox" /> Venda feita pelo site ou WhatsApp (não presencial)</label> : null}

        {erros.length ? <ul className="nf-erros" role="alert">{erros.map((m) => <li key={m}>{m}</li>)}</ul> : null}
        {ok ? (
          <div className="nf-ok" role="status">
            {MODELOS[modelo]} nº {ok.numero} autorizada. <a href={`/api/equipe/nfe/${ok.chave}/pdf`} rel="noreferrer" target="_blank">Abrir PDF</a> · <a href={`/api/equipe/nfe/${ok.chave}/xml`}>XML</a>
            <code>{ok.chave}</code>
          </div>
        ) : null}

        <button className="qe-btn qe-btn-primary nf-emitir" disabled={enviando} type="submit">{enviando ? "Emitindo…" : `${ambiente === 1 ? "Emitir" : "Emitir teste de"} ${MODELOS[modelo]}`}</button>
      </form>

      <div className="nfe-lado">
      <Cadastro />
      <section className="qe-card nf-lista">
        <h2>Últimas notas</h2>
        {notas.length ? (
          <ul>
            {notas.map((n) => (
              <li className={`nf-nota is-${n.status}`} key={n.id}>
                <div className="nf-nota-topo">
                  <b>{MODELOS[n.modelo as Modelo]} {n.numero}{n.ambiente === 2 ? " · teste" : ""}</b>
                  <span>{brl(n.valor_centavos)}</span>
                </div>
                <small>{n.dest_nome ?? "Sem cliente"} · {n.resumo}</small>
                <small>{dataHora(n.criado_em)}{n.emitida_por ? ` · ${n.emitida_por}` : ""} · <span className="nf-status">{STATUS[n.status] ?? n.status}</span>{n.cce_seq ? ` · ${n.cce_seq} carta(s) de correção` : ""}</small>
                {n.chave ? (
                  <div className="nf-acoes">
                    {n.status === "autorizada" || n.status === "cancelada" ? (
                      <>
                        <a href={`/api/equipe/nfe/${n.chave}/pdf`} rel="noreferrer" target="_blank">PDF</a>
                        <a href={`/api/equipe/nfe/${n.chave}/xml`}>XML</a>
                      </>
                    ) : null}
                    {n.status === "cancelada" ? <a href={`/api/equipe/nfe/${n.chave}/xml?evento=cancelamento`}>XML do cancelamento</a> : null}
                    {n.cce_seq ? <a href={`/api/equipe/nfe/${n.chave}/xml?evento=cce`}>XML da correção</a> : null}
                    {n.status === "incerta" || n.status === "enviando" ? <button className="qe-btn-text" onClick={() => void conferir(n.chave!)} type="button">Conferir na SEFAZ</button> : null}
                    {n.status === "autorizada" && n.modelo === 55 ? <button className="qe-btn-text" onClick={() => setAberto(aberto?.chave === n.chave && aberto.tipo === "cce" ? null : { chave: n.chave!, tipo: "cce" })} type="button">Carta de correção</button> : null}
                    {n.status === "autorizada" ? <button className="qe-btn-text" onClick={() => setAberto(aberto?.chave === n.chave && aberto.tipo === "cancelar" ? null : { chave: n.chave!, tipo: "cancelar" })} type="button">Cancelar nota</button> : null}
                  </div>
                ) : null}
                {aberto?.chave === n.chave && n.chave ? <Evento chave={n.chave} onFeito={() => { setAberto(null); void recarregar(); }} tipo={aberto.tipo} /> : null}
              </li>
            ))}
          </ul>
        ) : <p className="qe-hint">Nenhuma nota emitida por aqui ainda.</p>}
      </section>
      </div>
    </div>
  );
}

const tributacao = (p: ProdutoNfe) =>
  [`CSOSN ${p.csosn}`, `CFOP ${p.cfop}`, `PIS/COFINS ${p.cstPisCofins}`, p.cstIpi ? `IPI ${p.cstIpi}` : "", ORIGENS[p.origem]].filter(Boolean).join(" · ");

/** Uma linha de produto: escolhe pelo código (ou barras, ou nome) no cadastro; tributação vem de lá, só leitura. */
function ItemProduto({ linha, numero, onMuda, onTira }: { linha: Linha; numero: number; onMuda: (m: Partial<Linha>) => void; onTira?: () => void }) {
  const [texto, setTexto] = useState(linha.produto?.codigo ?? "");
  const [opcoes, setOpcoes] = useState<ProdutoNfe[]>([]);
  const [info, setInfo] = useState<string | null>(null);
  const pedido = useRef(0);

  async function buscar(valor: string) {
    setTexto(valor);
    const escolhido = opcoes.find((p) => p.codigo === valor || p.barras === valor);
    if (escolhido) return escolher(escolhido);
    if (linha.produto) onMuda({ produto: null });
    if (valor.trim().length < 2) return setOpcoes([]);
    const meu = ++pedido.current;
    const j = await pedirJson<{ produtos: ProdutoNfe[] }>(`/api/equipe/nfe/produtos?q=${encodeURIComponent(valor.trim())}`).catch(() => ({ produtos: [] }));
    if (meu !== pedido.current) return;
    setOpcoes(j.produtos);
    const exato = j.produtos.find((p) => p.codigo === valor.trim() || p.barras === valor.trim());
    if (exato) escolher(exato);
    else setInfo(j.produtos.length ? null : "Nada no cadastro com esse código ou nome.");
  }

  function escolher(p: ProdutoNfe) {
    setTexto(p.codigo);
    setInfo(null);
    onMuda({ produto: p, valor: p.vendaCentavos ? (p.vendaCentavos / 100).toFixed(2).replace(".", ",") : "" });
  }

  const p = linha.produto;
  return (
    <div className="nfe-item">
      <label className="qe-field nfe-desc">
        <span>Produto {numero}: código, barras ou nome</span>
        <input list={`nfe-prod-${numero}`} onChange={(e) => void buscar(e.target.value)} placeholder="Ex.: 20001" required value={texto} />
        <datalist id={`nfe-prod-${numero}`}>
          {opcoes.map((o) => <option key={o.codigo} value={o.codigo}>{`${o.descricao}${o.barras ? ` (barras ${o.barras})` : ""}${o.problema ? " — com problema" : ""}`}</option>)}
        </datalist>
      </label>
      <label className="qe-field"><span>Qtde.</span><input inputMode="numeric" onChange={(e) => onMuda({ quantidade: e.target.value })} required value={linha.quantidade} /></label>
      <label className="qe-field"><span>Valor unit. (R$)</span><input inputMode="decimal" onChange={(e) => onMuda({ valor: e.target.value })} placeholder="0,00" required value={linha.valor} /></label>
      {onTira ? <button aria-label={`Tirar produto ${numero}`} className="qe-btn-text" onClick={onTira} type="button">Tirar</button> : <span />}
      {p ? (
        <p className={`nfe-prod ${p.problema ? "is-problema" : ""}`}>
          <b>{p.descricao}</b> · {p.unidade} · NCM {p.ncm}{p.gtin ? ` · GTIN ${p.gtin}` : ""}
          <br />
          {p.problema ? `Não dá para emitir: ${p.problema}.` : tributacao(p)}
        </p>
      ) : info ? <p className="qe-hint nfe-prod">{info}</p> : null}
    </div>
  );
}

type RetornoPlanilha = { ok: boolean; total?: number; problemas?: Array<{ codigo: string; descricao: string; problema: string }>; erros?: string[] };

/** Cadastro de produtos usado nas notas: vem do relatório de produtos (.xlsx) do outro sistema. */
function Cadastro() {
  const [resumo, setResumo] = useState<{ total: number; comProblema: number | null } | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [retorno, setRetorno] = useState<RetornoPlanilha | null>(null);

  useEffect(() => {
    pedirJson<{ resumo: { total: number; comProblema: number | null } }>("/api/equipe/nfe/produtos").then((j) => setResumo(j.resumo)).catch(() => undefined);
  }, []);

  async function enviar(arquivo: File | undefined) {
    if (!arquivo) return;
    setEnviando(true);
    setRetorno(null);
    const corpo = new FormData();
    corpo.set("planilha", arquivo);
    const j = await pedirJson<RetornoPlanilha>("/api/equipe/nfe/produtos", { method: "POST", body: corpo }).catch((): RetornoPlanilha => ({ ok: false, erros: ["Sem resposta do servidor."] }));
    setRetorno(j);
    setEnviando(false);
    if (j.ok) setResumo({ total: j.total ?? 0, comProblema: j.problemas?.length ?? 0 });
  }

  return (
    <section className="qe-card nfe-cadastro">
      <h2>Produtos e tributação</h2>
      <p className="qe-hint">
        {resumo?.total ? `${resumo.total} produtos no cadastro${resumo.comProblema ? `, ${resumo.comProblema} com problema (não emitem)` : ""}.` : "Nenhum produto cadastrado: envie o relatório de produtos."}
      </p>
      <label className="qe-btn qe-btn-secondary nfe-arquivo">
        {enviando ? "Lendo planilha…" : "Atualizar com a planilha (.xlsx)"}
        <input accept=".xlsx" disabled={enviando} onChange={(e) => { void enviar(e.target.files?.[0]); e.target.value = ""; }} type="file" />
      </label>
      {retorno?.erros?.length ? <ul className="nf-erros" role="alert">{retorno.erros.map((m) => <li key={m}>{m}</li>)}</ul> : null}
      {retorno?.ok ? (
        <div className="nf-ok" role="status">
          {retorno.total} produtos importados.
          {retorno.problemas?.length ? (
            <details>
              <summary>{retorno.problemas.length} com problema</summary>
              <ul>{retorno.problemas.map((p) => <li key={p.codigo}>{p.codigo} {p.descricao}: {p.problema}</li>)}</ul>
            </details>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

function Evento({ chave, tipo, onFeito }: { chave: string; tipo: "cancelar" | "cce"; onFeito: () => void }) {
  const [texto, setTexto] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [erros, setErros] = useState<string[]>([]);
  const cancelar = tipo === "cancelar";

  async function confirmar() {
    if (!window.confirm(cancelar ? "Cancelar esta nota fiscal? Não dá para desfazer." : "Enviar esta carta de correção? Ela substitui a anterior, se houver.")) return;
    setEnviando(true);
    setErros([]);
    const j = await pedirJson<{ ok: boolean; erros?: string[] }>(`/api/equipe/nfe/${chave}/evento`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tipo, texto }),
    }).catch(() => ({ ok: false, erros: ["Sem resposta do servidor. Confira antes de tentar de novo."] }));
    setEnviando(false);
    if (j.ok) onFeito();
    else setErros(j.erros ?? ["Não deu certo."]);
  }

  return (
    <div className="nf-cancelar">
      <label className="qe-field">
        <span>{cancelar ? "Motivo do cancelamento (mínimo 15 letras)" : "O que corrigir (mínimo 15 letras)"}</span>
        <textarea maxLength={cancelar ? 255 : 1000} onChange={(e) => setTexto(e.target.value)} rows={cancelar ? 2 : 3} value={texto} />
      </label>
      {!cancelar ? <p className="qe-hint">Não corrige valor, quantidade, imposto, cliente ou data. Para isso, cancele e emita outra.</p> : null}
      {erros.length ? <ul className="nf-erros" role="alert">{erros.map((m) => <li key={m}>{m}</li>)}</ul> : null}
      <button className="qe-btn qe-btn-secondary" disabled={enviando || texto.trim().length < 15} onClick={confirmar} type="button">
        {enviando ? "Enviando…" : cancelar ? "Confirmar cancelamento" : "Enviar correção"}
      </button>
    </div>
  );
}
