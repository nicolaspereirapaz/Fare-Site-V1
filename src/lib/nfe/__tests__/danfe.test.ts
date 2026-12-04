// @vitest-environment node
import { writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { CODE128, code128c, lerDanfe } from "../danfe";
import { gerarDanfe } from "../danfe-pdf";
import { infNFeSupl, montarNfe, type DadosNfe } from "../nfe";
import { nfeProc } from "../sefaz";

const prot = (chave: string) =>
  `<protNFe versao="4.00"><infProt><tpAmb>2</tpAmb><verAplic>SP_NFE_PL009_V4</verAplic><chNFe>${chave}</chNFe><dhRecbto>2026-12-03T12:01:02-03:00</dhRecbto><nProt>135260000123456</nProt><digVal>x</digVal><cStat>100</cStat><xMotivo>Autorizado o uso da NF-e</xMotivo></infProt></protNFe>`;

const base: DadosNfe = {
  modelo: 55, ambiente: 2, serie: "10", numero: 7, cNF: "12345678", emissao: new Date("2026-12-03T15:00:00Z"),
  itens: [
    { descricao: "Caneca porcelana 325ml", ncm: "69120000", origem: "2", unidade: "UN", quantidade: 2, valorUnitCentavos: 5500, csosn: "102", cfop: "5102", cstPisCofins: "49" },
    { descricao: "Porta-retrato 15x21", ncm: "70139900", origem: "0", unidade: "UN", quantidade: 1, valorUnitCentavos: 3990, codigo: "19104", csosn: "300", cfop: "5102", cstPisCofins: "07", cstIpi: "53", gtin: "7891234567895" },
  ],
  dest: { doc: "11144477735", nome: "Cliente", cep: "13201014", logradouro: "Rua A", numero: "1", bairro: "Centro", cMun: "3525904", xMun: "Jundiai", uf: "SP" },
  pagamento: "17", frete: "9",
};

describe("Code 128", () => {
  it("tabela: 107 padrões únicos, 11 módulos (stop 13) e barras somando par", () => {
    expect(CODE128).toHaveLength(107);
    expect(new Set(CODE128).size).toBe(107);
    CODE128.forEach((p, i) => {
      const w = [...p].map(Number);
      expect(w.reduce((a, b) => a + b, 0), `padrão ${i}`).toBe(i === 106 ? 13 : 11);
      expect((w[0] + w[2] + w[4]) % 2, `padrão ${i}`).toBe(0);
    });
  });
  it("chave de 44 dígitos: start C + 22 pares + verificador + stop", () => {
    const w = code128c("3".repeat(44));
    expect(w).toHaveLength(24 * 6 + 7);
    expect(w.slice(0, 6).join("")).toBe(CODE128[105]);
    expect(w.slice(-7).join("")).toBe(CODE128[106]);
    // 33 em todas as posições: (105 + 33 * (1+...+22)) % 103 = 8454 % 103 = 8
    expect(w.slice(-13, -7).join("")).toBe(CODE128[8]);
  });
});

describe("DANFE", () => {
  it("lê a NF-e e gera o PDF A4", async () => {
    const { chave, xml } = montarNfe(base);
    const d = lerDanfe(nfeProc(xml, prot(chave)));
    expect(d).toMatchObject({ modelo: 55, ambiente: 2, chave, numero: "000.000.007", serie: "010", natOp: "VENDA DE MERCADORIA" });
    expect(d.itens[0]).toMatchObject({ codigo: "1", ncm: "69120000", csosn: "2102", cfop: "5102", qtd: "2", vUnit: "55,00", vTotal: "110,00" });
    expect(d.totais.vNF).toBe("149,90");
    expect(d.pagamentos).toEqual([{ forma: "PIX", valor: "149,90" }]);
    expect(d.protocolo).toMatch(/^135260000123456 - 03\/12\/2026/);
    const pdf = await gerarDanfe(d);
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    if (process.env.NFE_PDF_DIR) writeFileSync(path.join(process.env.NFE_PDF_DIR, "danfe.pdf"), pdf);
  }, 30_000);

  it("lê a NFC-e e gera o DANFCE com QR Code", async () => {
    const { chave, xml } = montarNfe({ ...base, modelo: 65, dest: undefined, pagamento: "01" });
    const d = lerDanfe(nfeProc(xml.replace("</infNFe>", `</infNFe>${infNFeSupl(chave, 2)}`), prot(chave)));
    expect(d.qrCode).toBe(`https://www.homologacao.nfce.fazenda.sp.gov.br/qrcode?p=${chave}|3|2`);
    expect(d.dest).toBeUndefined();
    const pdf = await gerarDanfe(d, { cancelada: true });
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    if (process.env.NFE_PDF_DIR) writeFileSync(path.join(process.env.NFE_PDF_DIR, "danfce.pdf"), pdf);
  }, 30_000);
});
