import { randomInt } from "node:crypto";
import { salvarCliente } from "@/lib/nfse/db";
import { so } from "@/lib/nfse/dps";
import { guardarEnvio, liberarNumero, marcarAutorizada, marcarCancelada, marcarDenegada, marcarIncerta, notaPorChave, produtoPorCodigo, reservarNumero, salvarCce } from "./db";
import { type Destinatario, type Frete, infNFeSupl, type Item, type Modelo, montarEvento, montarNfe, type TipoPagamento, totalCentavos, validarNota } from "./nfe";
import { ambienteNfe, assinarNfe, autorizar, consultarChave, consultarRecibo, enviarEvento, nfeProc, procEvento, type Retorno, situacaoProt } from "./sefaz";

/** Da tela vêm só o produto (código), a quantidade e o valor; descrição, NCM e tributação vêm do cadastro (planilha). */
export type ItemPedido = { codigo: string; quantidade: number; valorUnitCentavos: number };
export type Pedido = { modelo: Modelo; itens: ItemPedido[]; dest?: Destinatario; pagamento: TipoPagamento; frete: Frete; internet?: boolean };
export type Resultado = { ok: true; chave: string; numero: number } | { ok: false; erros: string[] };
type Simples = { ok: true } | { ok: false; erros: string[] };

/** 1 min para trás: a SEFAZ rejeita data de emissão "no futuro" se o relógio estiver adiantado. */
const agoraEmissao = () => new Date(Date.now() - 60_000);
const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));
const AUTORIZADA = new Set(["100", "150"]);
const DENEGADA = new Set(["110", "301", "302", "303"]);
const EVENTO_OK = new Set(["135", "136", "155"]);
const serieDo = (modelo: Modelo) => (modelo === 55 ? process.env.NFE_SERIE : process.env.NFCE_SERIE)?.trim() || "1";

/** Aplica o julgamento da SEFAZ à nota reservada. */
function registrar(id: number, nfe: string, r: Retorno, numero: number, chave: string): Resultado {
  if (r.protNFe) {
    const p = situacaoProt(r.protNFe);
    if (AUTORIZADA.has(p.cStat)) {
      marcarAutorizada(id, p.nProt, nfeProc(nfe, r.protNFe));
      return { ok: true, chave, numero };
    }
    if (DENEGADA.has(p.cStat)) {
      marcarDenegada(id, nfeProc(nfe, r.protNFe));
      return { ok: false, erros: [`Nota denegada pela SEFAZ: ${p.cStat} - ${p.xMotivo}`] };
    }
    liberarNumero(id);
    return { ok: false, erros: [`SEFAZ recusou: ${p.cStat} - ${p.xMotivo}`] };
  }
  liberarNumero(id);
  return { ok: false, erros: [`SEFAZ recusou: ${r.cStat} - ${r.xMotivo}`] };
}

/** Sem resposta clara: pergunta à SEFAZ pela chave antes de liberar o número. */
async function resolverDuvida(id: number, modelo: Modelo, ambiente: 1 | 2, nfe: string, chave: string, numero: number, motivo: string): Promise<Resultado> {
  const c = await consultarChave(modelo, ambiente, chave).catch(() => null);
  if (c?.protNFe && (AUTORIZADA.has(situacaoProt(c.protNFe).cStat) || DENEGADA.has(situacaoProt(c.protNFe).cStat))) return registrar(id, nfe, c, numero, chave);
  if (c?.cStat === "217") {
    liberarNumero(id);
    return { ok: false, erros: [motivo, "A nota não foi gerada. Pode tentar de novo."] };
  }
  marcarIncerta(id);
  return { ok: false, erros: [motivo, "Não deu para confirmar se a nota saiu. Use \"Conferir na SEFAZ\" na lista antes de tentar de novo."] };
}

/** Monta os itens com os dados do cadastro. Produto fora do cadastro ou com cadastro incompleto não entra na nota. */
export function itensDoCadastro(pedidos: ItemPedido[]): { itens: Item[]; erros: string[] } {
  const erros: string[] = [];
  const itens: Item[] = [];
  (Array.isArray(pedidos) ? pedidos : []).forEach((it, i) => {
    const prod = produtoPorCodigo(String(it?.codigo ?? "").trim());
    if (!prod) return erros.push(`Produto ${i + 1}: código "${it?.codigo ?? ""}" não está no cadastro de produtos.`);
    if (prod.problema) return erros.push(`Produto ${i + 1} (${prod.codigo} ${prod.descricao}): ${prod.problema}. Corrija no cadastro e envie a planilha de novo.`);
    itens.push({
      codigo: prod.codigo, gtin: prod.gtin, descricao: prod.descricao, ncm: prod.ncm, origem: prod.origem, unidade: prod.unidade,
      csosn: prod.csosn, cfop: prod.cfop, cstPisCofins: prod.cstPisCofins, cstIpi: prod.cstIpi || undefined,
      quantidade: it.quantidade, valorUnitCentavos: it.valorUnitCentavos,
    });
  });
  return { itens, erros };
}

/** emitidaPor: nome de quem da equipe emitiu (fica no histórico). */
export async function emitir(p: Pedido, emitidaPor?: string): Promise<Resultado> {
  const doCadastro = itensDoCadastro(p.itens);
  if (doCadastro.erros.length) return { ok: false, erros: doCadastro.erros };
  const erros = validarNota({ ...p, itens: doCadastro.itens });
  if (erros.length) return { ok: false, erros };

  const ambiente = ambienteNfe();
  const serie = serieDo(p.modelo);
  const dest = p.dest ? { ...p.dest, doc: so(p.dest.doc) } : undefined;
  const itens = doCadastro.itens;
  const resumo = itens.map((i) => `${i.quantidade}x ${i.descricao}`).join("; ").slice(0, 300);
  const reserva = reservarNumero({ modelo: p.modelo, ambiente, serie, valorCentavos: totalCentavos(itens), destNome: dest?.nome?.trim() || undefined, resumo, emitidaPor });

  let cNF = String(randomInt(0, 100_000_000)).padStart(8, "0");
  if (Number(cNF) === reserva.numero) cNF = String((Number(cNF) + 1) % 100_000_000).padStart(8, "0"); // regra: cNF diferente de nNF
  const { chave, xml } = montarNfe({ modelo: p.modelo, ambiente, serie, numero: reserva.numero, cNF, emissao: agoraEmissao(), itens, dest, pagamento: p.pagamento, frete: p.frete, internet: p.internet });

  let nfe: string;
  try {
    nfe = assinarNfe(xml, "infNFe");
    if (p.modelo === 65) nfe = nfe.replace("<Signature", `${infNFeSupl(chave, ambiente)}<Signature`);
  } catch (e) {
    liberarNumero(reserva.id);
    return { ok: false, erros: [(e as Error).message] };
  }
  guardarEnvio(reserva.id, chave, nfe);

  try {
    let r = await autorizar(p.modelo, ambiente, nfe, reserva.id);
    // Lote recebido para processar depois: busca o resultado pelo recibo algumas vezes.
    for (let i = 0; r.cStat === "103" && r.nRec && i < 5; i++) {
      await espera(2_000);
      r = await consultarRecibo(p.modelo, ambiente, r.nRec);
      if (r.cStat === "105") r = { ...r, cStat: "103" }; // 105 = ainda processando
    }
    if (r.cStat === "103") return resolverDuvida(reserva.id, p.modelo, ambiente, nfe, chave, reserva.numero, "A SEFAZ ainda não processou a nota.");
    // 204/539: duplicidade. A mesma nota já tinha chegado antes; a consulta traz o protocolo.
    const resultado =
      r.cStat === "204" || r.cStat === "539"
        ? await resolverDuvida(reserva.id, p.modelo, ambiente, nfe, chave, reserva.numero, `${r.cStat} - ${r.xMotivo}`)
        : registrar(reserva.id, nfe, r, reserva.numero, chave);
    // Histórico compartilhado com o emissor de NFS-e: o próximo CPF/CNPJ já vem preenchido.
    if (resultado.ok && dest?.nome?.trim()) {
      const { doc, nome, email, fone, cMun, cep, logradouro, numero, complemento, bairro } = dest;
      salvarCliente({ doc, nome, email, fone, cMun, cep, logradouro, numero, complemento, bairro });
    }
    return resultado;
  } catch (e) {
    return resolverDuvida(reserva.id, p.modelo, ambiente, nfe, chave, reserva.numero, `Falha de comunicação: ${(e as Error).message}`);
  }
}

/** Nota "incerta": consulta a SEFAZ e resolve (autorizada, ou número livre de novo). */
export async function conferir(chave: string): Promise<Simples> {
  const nota = notaPorChave(chave);
  if (!nota || !nota.xml) return { ok: false, erros: ["Nota não encontrada neste emissor."] };
  if (nota.status !== "incerta" && nota.status !== "enviando") return { ok: true };
  const r = await resolverDuvida(nota.id, nota.modelo as Modelo, nota.ambiente as 1 | 2, nota.xml, chave, nota.numero, "Conferência na SEFAZ.");
  return r.ok ? { ok: true } : { ok: false, erros: r.erros };
}

async function evento(chave: string, montar: (n: NonNullable<ReturnType<typeof notaPorChave>>) => Parameters<typeof montarEvento>[0]["evento"] | string, depois: (xml: string, n: NonNullable<ReturnType<typeof notaPorChave>>) => void): Promise<Simples> {
  const nota = notaPorChave(chave);
  if (!nota) return { ok: false, erros: ["Nota não encontrada neste emissor."] };
  if (nota.status !== "autorizada") return { ok: false, erros: [nota.status === "cancelada" ? "Esta nota já está cancelada." : "Só nota autorizada pode receber evento."] };
  const ev = montar(nota);
  if (typeof ev === "string") return { ok: false, erros: [ev] };
  const modelo = nota.modelo as Modelo;
  const ambiente = nota.ambiente as 1 | 2;
  let assinado: string;
  try {
    assinado = assinarNfe(montarEvento({ ambiente, chave, quando: agoraEmissao(), evento: ev }), "infEvento");
  } catch (e) {
    return { ok: false, erros: [(e as Error).message] };
  }
  try {
    const r = await enviarEvento(modelo, ambiente, assinado, Date.now() % 1e15);
    if (!EVENTO_OK.has(r.cStat) || !r.retEvento) return { ok: false, erros: [`SEFAZ recusou: ${r.cStat} - ${r.xMotivo}`] };
    depois(procEvento(assinado, r.retEvento), nota);
    return { ok: true };
  } catch (e) {
    return { ok: false, erros: [`Falha de comunicação: ${(e as Error).message}`, "Confira na SEFAZ antes de tentar de novo."] };
  }
}

/** Cancelamento (110111). Prazo da SEFAZ-SP: 24 h na NF-e; a NFC-e tem prazo menor. */
export function cancelar(chave: string, justificativa: string) {
  const texto = justificativa?.trim() ?? "";
  if (texto.length < 15 || texto.length > 255) return Promise.resolve<Simples>({ ok: false, erros: ["Explique o motivo com 15 a 255 caracteres."] });
  return evento(
    chave,
    (n) => (n.n_prot ? { tipo: "cancelamento", nProt: n.n_prot, justificativa: texto } : "Nota sem protocolo de autorização."),
    (xml) => marcarCancelada(chave, xml),
  );
}

/** Carta de correção (110110), só NF-e. Cada nova substitui a anterior; no máximo 20. */
export function cartaCorrecao(chave: string, correcao: string) {
  const texto = correcao?.trim() ?? "";
  if (texto.length < 15 || texto.length > 1000) return Promise.resolve<Simples>({ ok: false, erros: ["Escreva a correção com 15 a 1000 caracteres."] });
  return evento(
    chave,
    (n) => (n.modelo !== 55 ? "NFC-e não aceita carta de correção." : n.cce_seq >= 20 ? "Esta nota já tem 20 cartas de correção." : { tipo: "cce", seq: n.cce_seq + 1, correcao: texto }),
    (xml, n) => salvarCce(chave, n.cce_seq + 1, xml),
  );
}
