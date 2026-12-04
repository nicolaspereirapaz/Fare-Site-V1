/**
 * Lê o "relatório de produtos" (.xlsx) do outro sistema da loja e tira de cada linha a tributação cadastrada.
 * A nota segue a planilha: CSOSN, CFOP, CST de PIS/COFINS e de IPI, NCM e unidade vêm daqui, não de um padrão.
 */
import { inflateRawSync } from "node:zlib";
import { DOMParser, type Element as XmlElement } from "@xmldom/xmldom";
import { type Origem, PIS_NT } from "./nfe";

export type ProdutoNfe = {
  codigo: string;
  barras: string;
  /** GTIN válido (vai no cEAN) ou vazio (vai "SEM GTIN"). */
  gtin: string;
  descricao: string;
  ncm: string;
  unidade: string;
  vendaCentavos: number;
  origem: Origem;
  csosn: string;
  cfop: string;
  cstPisCofins: string;
  cstIpi: string;
  tributacao: string;
  /** Motivo para não emitir com este produto (cadastro incompleto ou tributação que o emissor não sabe montar). */
  problema: string;
};

/** Arquivos de um .zip (o .xlsx é um zip): só sem compressão (0) ou deflate (8), que é o que o Excel grava. */
export function lerZip(buf: Buffer): Map<string, Buffer> {
  const fim = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (fim < 0) throw new Error("O arquivo não é uma planilha .xlsx.");
  const total = buf.readUInt16LE(fim + 10);
  let p = buf.readUInt32LE(fim + 16);
  const arquivos = new Map<string, Buffer>();
  for (let i = 0; i < total; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error("Planilha corrompida.");
    const metodo = buf.readUInt16LE(p + 10);
    const tamanho = buf.readUInt32LE(p + 20);
    const [nLen, xLen, cLen] = [buf.readUInt16LE(p + 28), buf.readUInt16LE(p + 30), buf.readUInt16LE(p + 32)];
    const local = buf.readUInt32LE(p + 42);
    const nome = buf.toString("utf8", p + 46, p + 46 + nLen);
    const inicio = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const dados = buf.subarray(inicio, inicio + tamanho);
    if (metodo === 8) arquivos.set(nome, inflateRawSync(dados));
    else if (metodo === 0) arquivos.set(nome, dados);
    p += 46 + nLen + xLen + cLen;
  }
  return arquivos;
}

const xml = (b: Buffer | undefined) => (b ? (new DOMParser().parseFromString(b.toString("utf8"), "text/xml").documentElement as unknown as XmlElement) : undefined);
const tags = (e: XmlElement | undefined, nome: string) => (e ? (Array.from(e.getElementsByTagNameNS("*", nome)) as XmlElement[]) : []);
const coluna = (ref: string) => [...(ref.match(/^[A-Z]+/)?.[0] ?? "A")].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

/** Linhas da primeira aba, como texto. */
export function linhasXlsx(buf: Buffer): string[][] {
  const z = lerZip(buf);
  const compartilhados = tags(xml(z.get("xl/sharedStrings.xml")), "si").map((si) => tags(si, "t").map((t) => t.textContent ?? "").join(""));
  const aba = xml(z.get("xl/worksheets/sheet1.xml"));
  if (!aba) throw new Error("Planilha sem a primeira aba.");
  return tags(aba, "row").map((row) => {
    const linha: string[] = [];
    for (const c of tags(row, "c")) {
      const tipo = c.getAttribute("t");
      const v = tags(c, "v")[0]?.textContent ?? "";
      linha[coluna(c.getAttribute("r") ?? "A")] =
        tipo === "s" ? (compartilhados[Number(v)] ?? "") : tipo === "inlineStr" ? tags(c, "t").map((t) => t.textContent ?? "").join("") : v;
    }
    return Array.from(linha, (x) => (x ?? "").trim());
  });
}

/** GTIN-8/12/13/14 com dígito certo. Código interno de loja (prefixo 2) não é GTIN. */
export function gtinValido(v: string) {
  if (!/^(\d{8}|\d{12,14})$/.test(v) || (v.length === 13 && v.startsWith("2"))) return false;
  const d = [...v].map(Number);
  const soma = d.slice(0, -1).reverse().reduce((s, n, i) => s + n * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (soma % 10)) % 10 === d.at(-1);
}

/** CSTs que o emissor sabe montar sem alíquota (Simples Nacional). */
const CSOSN_OK = new Set(["102", "103", "300", "400"]);
const PIS_OUTR = new Set(["49", "99"]);
export const IPI_NT = new Set(["51", "52", "53", "54", "55"]);

const reais = (v: string) => {
  const t = v.replace(/R\$\s*/, "").replace(/\./g, "").replace(",", ".");
  return /^\d+(\.\d{1,2})?$/.test(t) ? Math.round(Number(t) * 100) : 0;
};

/** Uma linha da planilha (por nome de coluna) vira produto, com o motivo se não der para emitir. */
export function produtoDaLinha(c: Record<string, string>): ProdutoNfe {
  const trib = c.tributacao ?? "";
  const pega = (re: RegExp) => trib.match(re)?.[1] ?? "";
  const p = {
    codigo: c.codigo ?? "",
    barras: c.barras ?? "",
    gtin: gtinValido(c.barras ?? "") ? c.barras : "",
    descricao: (c.descricao ?? "").slice(0, 120),
    ncm: (c.ncm ?? "").replace(/\D/g, ""),
    unidade: (c.unidade ?? "").slice(0, 6),
    vendaCentavos: reais(c.venda ?? ""),
    // O relatório não traz a origem: "IMPORTADA" na tributação = estrangeira comprada no Brasil (2). A confirmar com o contador.
    origem: (/IMPORTAD/i.test(trib) ? "2" : "0") as Origem,
    csosn: pega(/CST\/CSOSN:\s*(\d+)/),
    cfop: pega(/CFOP:\s*(\d{4})/),
    cstPisCofins: pega(/CST PIS\/COFINS:\s*(\d{2})/),
    cstIpi: pega(/CST IPI:\s*(\d{2})/),
    tributacao: trib,
  };
  const problemas = [
    !trib && "sem tributação cadastrada",
    !/^\d{8}$/.test(p.ncm) || /^0+$/.test(p.ncm) ? `NCM inválido (${p.ncm || "vazio"})` : "",
    !p.descricao && "sem descrição",
    !p.unidade && "sem unidade",
    trib && !CSOSN_OK.has(p.csosn) && `CSOSN ${p.csosn || "?"} não suportado`,
    trib && !/^5\d{3}$/.test(p.cfop) && `CFOP ${p.cfop || "?"} não suportado`,
    trib && !PIS_NT.has(p.cstPisCofins) && !PIS_OUTR.has(p.cstPisCofins) && `CST PIS/COFINS ${p.cstPisCofins || "?"} não suportado`,
    p.cstIpi && !IPI_NT.has(p.cstIpi) && `CST IPI ${p.cstIpi} não suportado`,
  ].filter(Boolean);
  return { ...p, problema: problemas.join("; ") };
}

/** Planilha inteira: acha o cabeçalho pelos nomes (o relatório vem com acentos quebrados) e lê cada produto. */
export function produtosDaPlanilha(buf: Buffer): ProdutoNfe[] {
  const linhas = linhasXlsx(buf);
  const iCab = linhas.findIndex((l) => l.includes("NCM") && l.some((x) => /^tribut/i.test(x)));
  if (iCab < 0) throw new Error("Não achei o cabeçalho (Código, Barras, Descrição, Tributação, Unidade, Venda, NCM). É o relatório de produtos?");
  const cab = linhas[iCab];
  const col = (re: RegExp) => cab.findIndex((x) => re.test(x));
  const idx = {
    codigo: col(/^c.{1,2}digo$/i), barras: col(/^barras$/i), descricao: col(/^descri/i), tributacao: col(/^tribut/i),
    unidade: col(/^unidade$/i), venda: col(/^venda$/i), ncm: col(/^ncm$/i),
  };
  const faltando = Object.entries(idx).filter(([, i]) => i < 0).map(([k]) => k);
  if (faltando.length) throw new Error(`Faltam colunas na planilha: ${faltando.join(", ")}.`);
  return linhas
    .slice(iCab + 1)
    .filter((l) => l[idx.codigo])
    .map((l) => produtoDaLinha(Object.fromEntries(Object.entries(idx).map(([k, i]) => [k, l[i] ?? ""]))));
}
