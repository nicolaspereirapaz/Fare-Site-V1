/** Lê o nfeProc e devolve os campos do DANFE (NF-e) e do DANFCE (NFC-e) já formatados. */
import { DOMParser, type Element as XmlElement } from "@xmldom/xmldom";
import { documento } from "@/lib/nfse/danfse";
import { FRETES, PAGAMENTOS } from "./nfe";

type No = XmlElement | undefined;

const filhos = (pai: No, nome: string) => (pai ? (Array.from(pai.getElementsByTagNameNS("*", nome)) as XmlElement[]) : []);
const primeiro = (pai: No, nome: string): No => filhos(pai, nome)[0];
const txt = (pai: No, nome: string) => primeiro(pai, nome)?.textContent?.trim() || "";

const num = (v: string, casas = 2) => Number(v || 0).toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas });
/** Quantidade sem zeros inúteis: 2.0000 -> 2; 1.5000 -> 1,5. */
const qtd = (v: string) => Number(v || 0).toLocaleString("pt-BR", { maximumFractionDigits: 4 });
const dataHora = (iso: string) => (iso ? new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "medium" }) : "");
const fone = (v: string) => (v.length === 11 ? v.replace(/(\d{2})(\d{5})(\d{4})/, "($1) $2-$3") : v.length === 10 ? v.replace(/(\d{2})(\d{4})(\d{4})/, "($1) $2-$3") : v);
const cep = (v: string) => v.replace(/^(\d{5})(\d{3})$/, "$1-$2");
/** Chave em grupos de 4, como pede o Manual. */
export const chaveFormatada = (c: string) => c.replace(/(\d{4})(?=\d)/g, "$1 ");

export type ItemDanfe = { codigo: string; descricao: string; ncm: string; csosn: string; cfop: string; un: string; qtd: string; vUnit: string; vTotal: string };

export type Danfe = {
  modelo: 55 | 65;
  ambiente: 1 | 2;
  chave: string;
  numero: string;
  serie: string;
  emissao: string;
  natOp: string;
  protocolo?: string;
  emit: { nome: string; fantasia: string; cnpj: string; ie: string; endereco: string; cidade: string; fone: string };
  dest?: { nome: string; doc: string; ie: string; endereco: string; bairro: string; cep: string; cidade: string; uf: string; fone: string };
  itens: ItemDanfe[];
  totais: { vProd: string; vFrete: string; vSeg: string; vDesc: string; vOutro: string; vIPI: string; vNF: string; vBC: string; vICMS: string; vBCST: string; vST: string };
  frete: string;
  pagamentos: Array<{ forma: string; valor: string }>;
  troco?: string;
  infCpl: string;
  qrCode?: string;
  urlConsulta?: string;
};

export function lerDanfe(xml: string): Danfe {
  const doc = new DOMParser().parseFromString(xml, "text/xml").documentElement as unknown as XmlElement;
  const inf = primeiro(doc, "infNFe");
  const ide = primeiro(inf, "ide");
  const emit = primeiro(inf, "emit");
  const ender = primeiro(emit, "enderEmit");
  const dest = primeiro(inf, "dest");
  const ed = primeiro(dest, "enderDest");
  const tot = primeiro(inf, "ICMSTot");
  const prot = primeiro(doc, "infProt");
  const tpAmb = txt(ide, "tpAmb") === "1" ? 1 : 2;

  return {
    modelo: txt(ide, "mod") === "65" ? 65 : 55,
    ambiente: tpAmb,
    chave: (inf?.getAttribute("Id") ?? "").replace(/^NFe/, ""),
    numero: txt(ide, "nNF").padStart(9, "0").replace(/(\d{3})(\d{3})(\d{3})/, "$1.$2.$3"),
    serie: txt(ide, "serie").padStart(3, "0"),
    emissao: dataHora(txt(ide, "dhEmi")),
    natOp: txt(ide, "natOp"),
    protocolo: prot ? `${txt(prot, "nProt")} - ${dataHora(txt(prot, "dhRecbto"))}` : undefined,
    emit: {
      nome: txt(emit, "xNome"),
      fantasia: txt(emit, "xFant"),
      cnpj: documento(txt(emit, "CNPJ")) ?? "",
      ie: txt(emit, "IE"),
      endereco: `${txt(ender, "xLgr")}, ${txt(ender, "nro")}${txt(ender, "xCpl") ? ` ${txt(ender, "xCpl")}` : ""} - ${txt(ender, "xBairro")}`,
      cidade: `${txt(ender, "xMun")} - ${txt(ender, "UF")} - CEP ${cep(txt(ender, "CEP"))}`,
      fone: fone(txt(ender, "fone")),
    },
    dest: dest
      ? {
          nome: txt(dest, "xNome"),
          doc: documento(txt(dest, "CNPJ") || txt(dest, "CPF")) ?? "",
          ie: txt(dest, "IE"),
          endereco: ed ? `${txt(ed, "xLgr")}, ${txt(ed, "nro")}${txt(ed, "xCpl") ? ` ${txt(ed, "xCpl")}` : ""}` : "",
          bairro: txt(ed, "xBairro"),
          cep: cep(txt(ed, "CEP")),
          cidade: txt(ed, "xMun"),
          uf: txt(ed, "UF"),
          fone: fone(txt(ed, "fone")),
        }
      : undefined,
    itens: filhos(inf, "det").map((det) => {
      const p = primeiro(det, "prod");
      return {
        codigo: txt(p, "cProd"),
        descricao: txt(p, "xProd"),
        ncm: txt(p, "NCM"),
        csosn: `${txt(det, "orig")}${txt(det, "CSOSN") || txt(det, "CST")}`,
        cfop: txt(p, "CFOP"),
        un: txt(p, "uCom"),
        qtd: qtd(txt(p, "qCom")),
        vUnit: num(txt(p, "vUnCom")),
        vTotal: num(txt(p, "vProd")),
      };
    }),
    totais: {
      vProd: num(txt(tot, "vProd")), vFrete: num(txt(tot, "vFrete")), vSeg: num(txt(tot, "vSeg")), vDesc: num(txt(tot, "vDesc")), vOutro: num(txt(tot, "vOutro")),
      vIPI: num(txt(tot, "vIPI")), vNF: num(txt(tot, "vNF")), vBC: num(txt(tot, "vBC")), vICMS: num(txt(tot, "vICMS")), vBCST: num(txt(tot, "vBCST")), vST: num(txt(tot, "vST")),
    },
    frete: `${txt(inf, "modFrete")} - ${FRETES[txt(inf, "modFrete") as keyof typeof FRETES] ?? ""}`,
    pagamentos: filhos(inf, "detPag").map((p) => ({ forma: PAGAMENTOS[txt(p, "tPag") as keyof typeof PAGAMENTOS] ?? txt(p, "tPag"), valor: num(txt(p, "vPag")) })),
    troco: txt(inf, "vTroco") ? num(txt(inf, "vTroco")) : undefined,
    infCpl: txt(inf, "infCpl"),
    qrCode: txt(doc, "qrCode") || undefined,
    urlConsulta: txt(doc, "urlChave") || undefined,
  };
}

/** Code 128 C (só dígitos, de 2 em 2), para o código de barras da chave no DANFE. Larguras barra/espaço alternadas. */
export const CODE128 = [
  "212222", "222122", "222221", "121223", "121322", "131222", "122213", "122312", "132212", "221213", "221312", "231212", "112232", "122132", "122231", "113222",
  "123122", "123221", "223211", "221132", "221231", "213212", "223112", "312131", "311222", "321122", "321221", "312212", "322112", "322211", "212123", "212321",
  "232121", "111323", "131123", "131321", "112313", "132113", "132311", "211313", "231113", "231311", "112133", "112331", "132131", "113123", "113321", "133121",
  "313121", "211331", "231131", "213113", "213311", "213131", "311123", "311321", "331121", "312113", "312311", "332111", "314111", "221411", "431111", "111224",
  "111422", "121124", "121421", "141122", "141221", "112214", "112412", "122114", "122411", "142112", "142211", "241211", "221114", "413111", "241112", "134111",
  "111242", "121142", "121241", "114212", "124112", "124211", "411212", "421112", "421211", "212141", "214121", "412121", "111143", "111341", "131141", "114113",
  "114311", "411113", "411311", "113141", "114131", "311141", "411131", "211412", "211214", "211232", "2331112",
];

/** Larguras (em módulos) de barras e espaços alternados, começando por barra. Número de dígitos precisa ser par. */
export function code128c(digitos: string): number[] {
  if (!/^(\d\d)+$/.test(digitos)) throw new Error("Code 128 C precisa de número par de dígitos.");
  const valores = [105, ...(digitos.match(/\d\d/g) ?? []).map(Number)];
  const check = valores.reduce((s, v, i) => s + v * (i || 1), 0) % 103;
  return [...valores, check, 106].flatMap((v) => [...CODE128[v]].map(Number));
}
