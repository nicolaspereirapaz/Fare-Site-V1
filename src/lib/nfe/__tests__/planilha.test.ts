import { describe, expect, it } from "vitest";
import { gtinValido, produtoDaLinha } from "../planilha";

/** As três tributações que existem no relatório de produtos da loja (03/12/2026), com os acentos quebrados como vêm. */
const IMPORTADA = "TRIBUTA��O IMPORTADA PADR�O, CST/CSOSN: 102, ALIQUOTA:0 (CFOP: 5102) (CST/CSOSN: 102) (Al�q.ICMS: 0.00) (FCP: 0.00%) (CST PIS/COFINS: 49) (Al�q.PIS: 0.00) (Al�q.COFINS: 0.00)";
const PADRAO_300 = "PADRAO (CFOP: 5102) (CST/CSOSN: 300) (Al�q.ICMS: 0.00) (FCP: 0.00%) (CST PIS/COFINS: 07) (Al�q.PIS: 0.00) (Al�q.COFINS: 0.00) (CST IPI: 53) (Al�q.IPI: 0.00)";
const TRIB_300 = "TRIBUTA��O 300 (CFOP: 5102) (CST/CSOSN: 300) (Al�q.ICMS: 0.00) (FCP: 0.00%) (CST PIS/COFINS: 49) (Al�q.PIS: 0.00) (Al�q.COFINS: 0.00)";
const linha = (tributacao: string, ncm = "83063000") => ({ codigo: "20002", barras: "20001", descricao: "QUADRO 10X15 BORDA 2CM", tributacao, unidade: "UNID", venda: "R$11,90", ncm });

describe("produtoDaLinha", () => {
  it("importada padrão: CSOSN 102, PIS/COFINS 49, origem 2", () => {
    expect(produtoDaLinha(linha(IMPORTADA))).toMatchObject({ codigo: "20002", gtin: "", csosn: "102", cfop: "5102", cstPisCofins: "49", cstIpi: "", origem: "2", vendaCentavos: 1190, problema: "" });
  });
  it("padrão 300: CSOSN 300, PIS/COFINS 07, IPI 53, origem 0", () => {
    expect(produtoDaLinha(linha(PADRAO_300))).toMatchObject({ csosn: "300", cstPisCofins: "07", cstIpi: "53", origem: "0", problema: "" });
  });
  it("tributação 300: CSOSN 300, PIS/COFINS 49, sem IPI", () => {
    expect(produtoDaLinha(linha(TRIB_300))).toMatchObject({ csosn: "300", cstPisCofins: "49", cstIpi: "", problema: "" });
  });
  it("NCM 00000000 e sem tributação viram problema", () => {
    expect(produtoDaLinha(linha(IMPORTADA, "00000000")).problema).toBe("NCM inválido (00000000)");
    expect(produtoDaLinha(linha("", "")).problema).toBe("sem tributação cadastrada; NCM inválido (vazio)");
  });
  it("tributação que o emissor não monta vira problema", () => {
    expect(produtoDaLinha(linha("(CFOP: 6102) (CST/CSOSN: 500) (CST PIS/COFINS: 01)")).problema).toBe("CSOSN 500 não suportado; CFOP 6102 não suportado; CST PIS/COFINS 01 não suportado");
  });
});

describe("gtinValido", () => {
  it("aceita GTIN-13 com dígito certo; recusa dígito errado, código interno (2...) e códigos curtos", () => {
    expect(gtinValido("7891234567895")).toBe(true);
    expect(gtinValido("7891234567890")).toBe(false);
    expect(gtinValido("2000000000008")).toBe(false);
    expect(gtinValido("20001")).toBe(false);
  });
});
