/**
 * Monta o XML da NF-e (modelo 55) e da NFC-e (modelo 65), leiaute 4.00 (PL_010), e dos eventos.
 * Módulo puro: sem rede, sem certificado, sem banco (a tela também importa daqui). Assinatura e envio ficam em sefaz.ts.
 */
import { horaBrasilia, so } from "@/lib/nfse/dps";

/** Dados do cadastro da SEFAZ-SP (consulta de 03/12/2026). Mudou o endereço: muda aqui. */
export const EMITENTE = {
  cnpj: "50344377000136",
  ie: "120673730112",
  nome: "FARE FOTO ARTIGOS FOTOGRAFICOS LTDA",
  fantasia: "FARE FOTO",
  xLgr: "RUA DO ROSARIO",
  nro: "68",
  xBairro: "CENTRO",
  cMun: "3525904",
  xMun: "JUNDIAI",
  uf: "SP",
  cep: "13201014",
  fone: "11953147703",
} as const;

/** Software próprio: a Fare é a responsável técnica (SP exige o grupo infRespTec). */
const RESP_TEC = { contato: "FARE FOTO", email: "farefoto1@gmail.com" };

export type Modelo = 55 | 65;
export const MODELOS = { 55: "NF-e", 65: "NFC-e" } as const;

export const PAGAMENTOS = {
  "01": "Dinheiro",
  "17": "PIX",
  "03": "Cartão de crédito",
  "04": "Cartão de débito",
  "15": "Boleto",
  "90": "Sem pagamento",
} as const;
export type TipoPagamento = keyof typeof PAGAMENTOS;
/** Cartão e PIX pedem o grupo card; tpIntegra 2 = maquininha não integrada ao sistema. */
const COM_CARD = new Set<string>(["03", "04", "17"]);

export const FRETES = { "9": "Sem frete", "0": "Por conta da Fare", "1": "Por conta do cliente" } as const;
export type Frete = keyof typeof FRETES;

export const ORIGENS = { "0": "Nacional", "2": "Importado, comprado no Brasil" } as const;
export type Origem = keyof typeof ORIGENS;

/** Item da nota: dados e tributação vêm do cadastro de produtos (planilha), só quantidade e valor vêm da tela. */
export type Item = {
  descricao: string;
  /** 8 dígitos. */
  ncm: string;
  origem: Origem;
  unidade: string;
  quantidade: number;
  valorUnitCentavos: number;
  codigo?: string;
  /** GTIN do produto; vazio = "SEM GTIN". */
  gtin?: string;
  /** CSOSN do Simples (102, 103, 300 ou 400). */
  csosn: string;
  /** CFOP de venda dentro de SP (5xxx); fora de SP vira 6xxx. */
  cfop: string;
  cstPisCofins: string;
  /** CST de IPI não tributado (51 a 55); vazio = sem grupo IPI. Só NF-e. */
  cstIpi?: string;
};

export type Destinatario = {
  /** CPF (11) ou CNPJ (14), só dígitos. */
  doc: string;
  nome: string;
  /** Inscrição estadual do cliente: com ela a venda é para contribuinte (não é consumidor final). */
  ie?: string;
  email?: string;
  fone?: string;
  cep?: string;
  logradouro?: string;
  numero?: string;
  complemento?: string;
  bairro?: string;
  /** Código IBGE da cidade. */
  cMun?: string;
  xMun?: string;
  uf?: string;
};

export type DadosNfe = {
  modelo: Modelo;
  ambiente: 1 | 2;
  serie: string;
  numero: number;
  /** Código numérico aleatório de 8 dígitos que entra na chave. */
  cNF: string;
  emissao: Date;
  itens: Item[];
  dest?: Destinatario;
  pagamento: TipoPagamento;
  frete: Frete;
  /** Venda pela internet (indPres 2); senão presencial. Só NF-e. */
  internet?: boolean;
};

export const HOMOLOG_DEST = "NF-E EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL";
export const HOMOLOG_ITEM = "NOTA FISCAL EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL";
const SIMPLES = "DOCUMENTO EMITIDO POR ME OU EPP OPTANTE PELO SIMPLES NACIONAL. NAO GERA DIREITO A CREDITO FISCAL DE IPI.";
const NS = "http://www.portalfiscal.inf.br/nfe";

/** URLs do QR Code e da consulta da NFC-e em SP (entram na nota e no DANFCE). */
export const URL_NFCE = {
  1: { qr: "https://www.nfce.fazenda.sp.gov.br/qrcode", consulta: "https://www.nfce.fazenda.sp.gov.br/consulta" },
  2: { qr: "https://www.homologacao.nfce.fazenda.sp.gov.br/qrcode", consulta: "https://www.homologacao.nfce.fazenda.sp.gov.br/consulta" },
} as const;

const esc = (s: string) => s.trim().replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
const tag = (nome: string, valor: string | undefined) => (valor?.trim() ? `<${nome}>${esc(valor)}</${nome}>` : "");
const v2 = (centavos: number) => (centavos / 100).toFixed(2);

/** Dígito da chave: módulo 11, pesos 2 a 9 da direita para a esquerda; resto 0 ou 1 dá 0. */
export function digitoChave(c43: string) {
  let soma = 0;
  for (let i = c43.length - 1, peso = 2; i >= 0; i--, peso = peso === 9 ? 2 : peso + 1) soma += Number(c43[i]) * peso;
  const resto = soma % 11;
  return resto < 2 ? 0 : 11 - resto;
}

/** cUF(2) AAMM(4) CNPJ(14) modelo(2) série(3) número(9) tpEmis(1) cNF(8) DV(1). */
export function montarChave(d: Pick<DadosNfe, "modelo" | "emissao" | "serie" | "numero" | "cNF">) {
  const aamm = horaBrasilia(d.emissao).dCompet.slice(2, 7).replace("-", "");
  const base = `35${aamm}${EMITENTE.cnpj}${d.modelo}${d.serie.padStart(3, "0")}${String(d.numero).padStart(9, "0")}1${d.cNF}`;
  return base + digitoChave(base);
}

/** Indicadores que dependem de quem compra e de onde. */
export function operacao(modelo: Modelo, dest?: Pick<Destinatario, "uf" | "ie">) {
  const foraDeSp = modelo === 55 && !!dest?.uf && dest.uf !== EMITENTE.uf;
  const contribuinte = modelo === 55 && !!dest?.ie?.trim();
  return { idDest: foraDeSp ? 2 : 1, indIEDest: contribuinte ? 1 : 9, indFinal: contribuinte ? 0 : 1 };
}

/** O cadastro traz o CFOP de dentro do estado (5102); venda para outro estado troca o 5 por 6 (6102). */
export const cfopDaOperacao = (cfop: string, idDest: number) => (idDest === 2 ? `6${cfop.slice(1)}` : cfop);

export const totalCentavos = (itens: Pick<Item, "quantidade" | "valorUnitCentavos">[]) => itens.reduce((t, i) => t + i.quantidade * i.valorUnitCentavos, 0);

const temEndereco = (d: Destinatario) => !!(d.cep && d.logradouro && d.numero && d.bairro && d.cMun && d.xMun && d.uf);

/** Confere o pedido antes de gastar um número. Lista vazia = pode emitir. */
export function validarNota(p: { modelo?: unknown; itens?: Item[]; dest?: Destinatario; pagamento?: string; frete?: string }): string[] {
  const erros: string[] = [];
  if (p.modelo !== 55 && p.modelo !== 65) return ["Escolha NF-e ou NFC-e."];
  const itens = Array.isArray(p.itens) ? p.itens : [];
  if (!itens.length) erros.push("Inclua pelo menos um produto.");
  if (itens.length > 990) erros.push("No máximo 990 produtos por nota.");
  itens.forEach((it, i) => {
    const n = `Produto ${i + 1}`;
    if (!it?.descricao?.trim()) erros.push(`${n}: preencha a descrição.`);
    else if (it.descricao.trim().length > 120) erros.push(`${n}: descrição com mais de 120 letras.`);
    if (!/^\d{8}$/.test(so(it?.ncm ?? ""))) erros.push(`${n}: NCM precisa de 8 dígitos.`);
    if (!(it?.origem in ORIGENS)) erros.push(`${n}: escolha a origem.`);
    if (!it?.unidade?.trim() || it.unidade.trim().length > 6) erros.push(`${n}: unidade com 1 a 6 letras (ex.: UN).`);
    if (!Number.isInteger(it?.quantidade) || it.quantidade <= 0) erros.push(`${n}: quantidade precisa ser um número inteiro maior que zero.`);
    if (!Number.isInteger(it?.valorUnitCentavos) || it.valorUnitCentavos <= 0) erros.push(`${n}: valor inválido.`);
    if (!/^\d{3}$/.test(it?.csosn ?? "") || !/^5\d{3}$/.test(it?.cfop ?? "") || !/^\d{2}$/.test(it?.cstPisCofins ?? "")) erros.push(`${n}: sem tributação cadastrada.`);
  });
  if (!p.pagamento || !(p.pagamento in PAGAMENTOS)) erros.push("Escolha a forma de pagamento.");
  if (p.modelo === 65 && p.pagamento === "90") erros.push("NFC-e precisa de forma de pagamento.");
  if (!p.frete || !(p.frete in FRETES)) erros.push("Escolha o frete.");
  if (p.modelo === 65 && p.frete !== "9") erros.push("NFC-e é venda no balcão: sem frete.");

  const d = p.dest;
  if (p.modelo === 55 && !d) erros.push("NF-e precisa do cliente (CPF ou CNPJ, nome e endereço).");
  if (d) {
    const doc = so(d.doc ?? "");
    if (doc.length !== 11 && doc.length !== 14) erros.push("CPF/CNPJ do cliente deve ter 11 ou 14 dígitos.");
    if (p.modelo === 55 && !d.nome?.trim()) erros.push("Preencha o nome do cliente.");
    if (p.modelo === 55 && !temEndereco(d)) erros.push("NF-e precisa do endereço completo do cliente (CEP, rua, número, bairro e cidade).");
    if (d.ie?.trim() && !/^\d{2,14}$/.test(so(d.ie))) erros.push("Inscrição estadual do cliente inválida.");
    const op = operacao(p.modelo, d);
    // Consumidor final de outro estado tem DIFAL (grupo ICMSUFDest): fica para quando o contador definir.
    if (op.idDest === 2 && op.indFinal === 1) erros.push("Venda para consumidor de outro estado tem DIFAL: ainda não sai por aqui. Fale com o contador.");
  }
  return erros;
}

function destXml(d: Destinatario, ambiente: 1 | 2, indIEDest: number) {
  const doc = so(d.doc);
  const id = doc.length === 14 ? `<CNPJ>${doc}</CNPJ>` : `<CPF>${doc}</CPF>`;
  const nome = d.nome?.trim() ? (ambiente === 2 ? HOMOLOG_DEST : d.nome) : undefined;
  const fone = so(d.fone ?? "");
  const end = temEndereco(d)
    ? `<enderDest>${tag("xLgr", d.logradouro)}${tag("nro", d.numero)}${tag("xCpl", d.complemento)}${tag("xBairro", d.bairro)}` +
      `<cMun>${so(d.cMun!)}</cMun>${tag("xMun", d.xMun)}<UF>${esc(d.uf!)}</UF><CEP>${so(d.cep!)}</CEP><cPais>1058</cPais><xPais>BRASIL</xPais>` +
      `${fone.length >= 6 && fone.length <= 14 ? `<fone>${fone}</fone>` : ""}</enderDest>`
    : "";
  return `<dest>${id}${tag("xNome", nome)}${end}<indIEDest>${indIEDest}</indIEDest>${indIEDest === 1 ? `<IE>${so(d.ie!)}</IE>` : ""}${tag("email", d.email)}</dest>`;
}

/** PIS e COFINS sem valor (Simples): não tributado (04 a 09) ou outras operações (49, 99). */
export const PIS_NT = new Set(["04", "05", "06", "07", "08", "09"]);
function pisCofins(cst: string) {
  if (PIS_NT.has(cst)) return `<PIS><PISNT><CST>${cst}</CST></PISNT></PIS><COFINS><COFINSNT><CST>${cst}</CST></COFINSNT></COFINS>`;
  return (
    `<PIS><PISOutr><CST>${cst}</CST><vBC>0.00</vBC><pPIS>0.0000</pPIS><vPIS>0.00</vPIS></PISOutr></PIS>` +
    `<COFINS><COFINSOutr><CST>${cst}</CST><vBC>0.00</vBC><pCOFINS>0.0000</pCOFINS><vCOFINS>0.00</vCOFINS></COFINSOutr></COFINS>`
  );
}

function itemXml(it: Item, n: number, d: DadosNfe, idDest: number) {
  const xProd = n === 1 && d.modelo === 65 && d.ambiente === 2 ? HOMOLOG_ITEM : it.descricao;
  const q = it.quantidade.toFixed(4);
  const un = esc(it.unidade.toUpperCase());
  return (
    `<det nItem="${n}"><prod>` +
    `<cProd>${esc(it.codigo?.trim() || String(n))}</cProd><cEAN>${it.gtin || "SEM GTIN"}</cEAN><xProd>${esc(xProd)}</xProd><NCM>${so(it.ncm)}</NCM>` +
    `<CFOP>${cfopDaOperacao(it.cfop, idDest)}</CFOP>` +
    `<uCom>${un}</uCom><qCom>${q}</qCom><vUnCom>${v2(it.valorUnitCentavos)}</vUnCom><vProd>${v2(it.quantidade * it.valorUnitCentavos)}</vProd>` +
    `<cEANTrib>${it.gtin || "SEM GTIN"}</cEANTrib><uTrib>${un}</uTrib><qTrib>${q}</qTrib><vUnTrib>${v2(it.valorUnitCentavos)}</vUnTrib><indTot>1</indTot>` +
    `</prod><imposto>` +
    // Tributação do cadastro do produto (planilha). ICMSSN102 é o grupo dos CSOSN 102, 103, 300 e 400. NFC-e não leva IPI.
    `<ICMS><ICMSSN102><orig>${it.origem}</orig><CSOSN>${it.csosn}</CSOSN></ICMSSN102></ICMS>` +
    (d.modelo === 55 && it.cstIpi ? `<IPI><cEnq>999</cEnq><IPINT><CST>${it.cstIpi}</CST></IPINT></IPI>` : "") +
    pisCofins(it.cstPisCofins) +
    `</imposto></det>`
  );
}

/** XML da nota sem assinatura e sem declaração <?xml?> (vai dentro do enviNFe). */
export function montarNfe(d: DadosNfe) {
  const chave = montarChave(d);
  const { dhEmi } = horaBrasilia(d.emissao);
  const op = operacao(d.modelo, d.dest);
  const total = totalCentavos(d.itens);
  const indPres = d.modelo === 55 && d.internet ? 2 : 1;
  const vPag = d.pagamento === "90" ? 0 : total;
  const zeros = (...nomes: string[]) => nomes.map((n) => `<${n}>0.00</${n}>`).join("");

  const xml =
    `<NFe xmlns="${NS}"><infNFe versao="4.00" Id="NFe${chave}">` +
    `<ide><cUF>35</cUF><cNF>${d.cNF}</cNF><natOp>VENDA DE MERCADORIA</natOp><mod>${d.modelo}</mod><serie>${Number(d.serie)}</serie><nNF>${d.numero}</nNF>` +
    `<dhEmi>${dhEmi}</dhEmi>${d.modelo === 55 ? `<dhSaiEnt>${dhEmi}</dhSaiEnt>` : ""}<tpNF>1</tpNF><idDest>${op.idDest}</idDest><cMunFG>${EMITENTE.cMun}</cMunFG>` +
    `<tpImp>${d.modelo === 55 ? 1 : 4}</tpImp><tpEmis>1</tpEmis><cDV>${chave.at(-1)}</cDV><tpAmb>${d.ambiente}</tpAmb><finNFe>1</finNFe>` +
    `<indFinal>${op.indFinal}</indFinal><indPres>${indPres}</indPres>${indPres === 2 ? "<indIntermed>0</indIntermed>" : ""}<procEmi>0</procEmi><verProc>FareNFe-0.1</verProc></ide>` +
    `<emit><CNPJ>${EMITENTE.cnpj}</CNPJ><xNome>${EMITENTE.nome}</xNome><xFant>${EMITENTE.fantasia}</xFant>` +
    `<enderEmit><xLgr>${EMITENTE.xLgr}</xLgr><nro>${EMITENTE.nro}</nro><xBairro>${EMITENTE.xBairro}</xBairro><cMun>${EMITENTE.cMun}</cMun><xMun>${EMITENTE.xMun}</xMun>` +
    `<UF>${EMITENTE.uf}</UF><CEP>${EMITENTE.cep}</CEP><cPais>1058</cPais><xPais>BRASIL</xPais><fone>${EMITENTE.fone}</fone></enderEmit>` +
    `<IE>${EMITENTE.ie}</IE><CRT>1</CRT></emit>` +
    (d.dest ? destXml(d.dest, d.ambiente, op.indIEDest) : "") +
    d.itens.map((it, i) => itemXml(it, i + 1, d, op.idDest)).join("") +
    `<total><ICMSTot>${zeros("vBC", "vICMS", "vICMSDeson", "vFCP", "vBCST", "vST", "vFCPST", "vFCPSTRet")}<vProd>${v2(total)}</vProd>` +
    `${zeros("vFrete", "vSeg", "vDesc", "vII", "vIPI", "vIPIDevol", "vPIS", "vCOFINS", "vOutro")}<vNF>${v2(total)}</vNF></ICMSTot></total>` +
    `<transp><modFrete>${d.frete}</modFrete></transp>` +
    `<pag><detPag>${d.pagamento === "90" ? "" : "<indPag>0</indPag>"}<tPag>${d.pagamento}</tPag><vPag>${v2(vPag)}</vPag>` +
    `${COM_CARD.has(d.pagamento) ? "<card><tpIntegra>2</tpIntegra></card>" : ""}</detPag></pag>` +
    `<infAdic><infCpl>${SIMPLES}</infCpl></infAdic>` +
    `<infRespTec><CNPJ>${EMITENTE.cnpj}</CNPJ><xContato>${RESP_TEC.contato}</xContato><email>${RESP_TEC.email}</email><fone>${EMITENTE.fone}</fone></infRespTec>` +
    `</infNFe></NFe>`;
  return { chave, xml };
}

/** QR Code da NFC-e, versão 3 emissão online (NT 2025.001): só chave, versão e ambiente, sem CSC. */
export function infNFeSupl(chave: string, ambiente: 1 | 2) {
  const u = URL_NFCE[ambiente];
  return `<infNFeSupl><qrCode>${u.qr}?p=${chave}|3|${ambiente}</qrCode><urlChave>${u.consulta}</urlChave></infNFeSupl>`;
}

export const CONDICAO_CCE =
  "A Carta de Correcao e disciplinada pelo paragrafo 1o-A do art. 7o do Convenio S/N, de 15 de dezembro de 1970 e pode ser utilizada para regularizacao de erro ocorrido na emissao de documento fiscal, desde que o erro nao esteja relacionado com: I - as variaveis que determinam o valor do imposto tais como: base de calculo, aliquota, diferenca de preco, quantidade, valor da operacao ou da prestacao; II - a correcao de dados cadastrais que implique mudanca do remetente ou do destinatario; III - a data de emissao ou de saida.";

export type Evento =
  | { tipo: "cancelamento"; nProt: string; justificativa: string }
  | { tipo: "cce"; seq: number; correcao: string };

/** Evento sem assinatura: cancelamento (110111) ou carta de correção (110110). */
export function montarEvento(d: { ambiente: 1 | 2; chave: string; quando: Date; evento: Evento }) {
  const e = d.evento;
  const tpEvento = e.tipo === "cancelamento" ? "110111" : "110110";
  const seq = e.tipo === "cancelamento" ? 1 : e.seq;
  const det =
    e.tipo === "cancelamento"
      ? `<descEvento>Cancelamento</descEvento><nProt>${e.nProt}</nProt><xJust>${esc(e.justificativa)}</xJust>`
      : `<descEvento>Carta de Correcao</descEvento><xCorrecao>${esc(e.correcao)}</xCorrecao><xCondUso>${CONDICAO_CCE}</xCondUso>`;
  return (
    `<evento xmlns="${NS}" versao="1.00"><infEvento Id="ID${tpEvento}${d.chave}${String(seq).padStart(2, "0")}">` +
    `<cOrgao>35</cOrgao><tpAmb>${d.ambiente}</tpAmb><CNPJ>${EMITENTE.cnpj}</CNPJ><chNFe>${d.chave}</chNFe><dhEvento>${horaBrasilia(d.quando).dhEmi}</dhEvento>` +
    `<tpEvento>${tpEvento}</tpEvento><nSeqEvento>${seq}</nSeqEvento><verEvento>1.00</verEvento><detEvento versao="1.00">${det}</detEvento>` +
    `</infEvento></evento>`
  );
}
