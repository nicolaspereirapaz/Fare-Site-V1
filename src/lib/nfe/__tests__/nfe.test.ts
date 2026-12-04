// @vitest-environment node
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import forge from "node-forge";
import { SignedXml } from "xml-crypto";
import { validateXML } from "xmllint-wasm";
import { beforeAll, describe, expect, it } from "vitest";
import { cfopDaOperacao, digitoChave, HOMOLOG_DEST, HOMOLOG_ITEM, infNFeSupl, montarChave, montarEvento, montarNfe, operacao, validarNota, type DadosNfe } from "../nfe";
import { assinarNfe } from "../sefaz";

/** Valida no XSD oficial (PL_010 V1.30, baixado do sped-nfe). */
async function xsd(xml: string, raiz: string) {
  const pasta = path.join(__dirname, "xsd");
  const xsds = readdirSync(pasta).map((fileName) => ({ fileName, contents: readFileSync(path.join(pasta, fileName), "utf8") }));
  const r = await validateXML({ xml: { fileName: "nota.xml", contents: xml }, schema: xsds.find((x) => x.fileName === raiz)!, preload: xsds.filter((x) => x.fileName !== raiz) });
  return r.errors.map((e) => e.message);
}

let certPem = "";
beforeAll(() => {
  const chaves = forge.pki.rsa.generateKeyPair(2048);
  const cert = forge.pki.createCertificate();
  cert.publicKey = chaves.publicKey;
  cert.serialNumber = "01";
  cert.validity.notBefore = new Date(Date.now() - 86_400_000);
  cert.validity.notAfter = new Date(Date.now() + 86_400_000);
  cert.setSubject([{ name: "commonName", value: "TESTE:50344377000136" }]);
  cert.setIssuer([{ name: "commonName", value: "TESTE:50344377000136" }]);
  cert.sign(chaves.privateKey, forge.md.sha256.create());
  const arquivo = path.join(mkdtempSync(path.join(tmpdir(), "nfe-")), "teste.pfx");
  writeFileSync(arquivo, Buffer.from(forge.asn1.toDer(forge.pkcs12.toPkcs12Asn1(chaves.privateKey, [cert], "1234", { algorithm: "3des" })).getBytes(), "binary"));
  process.env.NFSE_PFX_PATH = arquivo;
  process.env.NFSE_PFX_SENHA = "1234";
  certPem = forge.pki.certificateToPem(cert);
}, 30_000);

const confere = (assinado: string) => {
  const v = new SignedXml({ publicCert: certPem, getCertFromKeyInfo: () => null });
  v.loadSignature(assinado.match(/<Signature[\s\S]*<\/Signature>/)![0]);
  return v.checkSignature(assinado);
};

const base: DadosNfe = {
  modelo: 55,
  ambiente: 2,
  serie: "10",
  numero: 1,
  cNF: "12345678",
  emissao: new Date("2026-12-03T15:00:00Z"),
  itens: [
    { descricao: "Caneca porcelana 325ml", ncm: "6912.00.00", origem: "2", unidade: "un", quantidade: 2, valorUnitCentavos: 5500, csosn: "102", cfop: "5102", cstPisCofins: "49" },
    { descricao: "Porta-retrato 15x21", ncm: "70139900", origem: "0", unidade: "UN", quantidade: 1, valorUnitCentavos: 3990, codigo: "19104", csosn: "300", cfop: "5102", cstPisCofins: "07", cstIpi: "53", gtin: "7891234567895" },
  ],
  dest: { doc: "123.456.789-09", nome: "Cliente Teste", cep: "13201-014", logradouro: "Rua A", numero: "1", bairro: "Centro", cMun: "3525904", xMun: "Jundiaí", uf: "SP", fone: "(11) 4521-0000" },
  pagamento: "17",
  frete: "9",
};

describe("chave de acesso", () => {
  it("calcula o DV do exemplo do Manual de Orientação", () => {
    expect(digitoChave("5206043300991100250655012000000780026730161")).toBe(5);
  });
  it("monta 44 dígitos com UF 35, AAMM, CNPJ, modelo, série e número", () => {
    const c = montarChave(base);
    expect(c).toMatch(/^352612503443770001365501000000000111234567\d\d$/);
    expect(c).toHaveLength(44);
    expect(Number(c.at(-1))).toBe(digitoChave(c.slice(0, 43)));
  });
});

describe("operacao", () => {
  it("SP para consumidor: interna, consumidor final", () => expect(operacao(55, { uf: "SP" })).toEqual({ idDest: 1, indIEDest: 9, indFinal: 1 }));
  it("outro estado com IE: interestadual, contribuinte", () => expect(operacao(55, { uf: "MG", ie: "0623079040081" })).toEqual({ idDest: 2, indIEDest: 1, indFinal: 0 }));
  it("NFC-e é sempre interna", () => expect(operacao(65, { uf: "MG" }).idDest).toBe(1));
  it("CFOP do cadastro: 5 dentro de SP, 6 fora", () => {
    expect(cfopDaOperacao("5102", 1)).toBe("5102");
    expect(cfopDaOperacao("5102", 2)).toBe("6102");
  });
});

describe("validarNota", () => {
  it("aceita a nota de exemplo", () => expect(validarNota(base)).toEqual([]));
  it("NF-e sem cliente e sem endereço é recusada", () => {
    expect(validarNota({ ...base, dest: undefined })).toContain("NF-e precisa do cliente (CPF ou CNPJ, nome e endereço).");
    expect(validarNota({ ...base, dest: { doc: "12345678909", nome: "X" } }).join()).toMatch(/endereço completo/);
  });
  it("NFC-e sem cliente passa; com frete ou sem pagamento não", () => {
    expect(validarNota({ ...base, modelo: 65, dest: undefined })).toEqual([]);
    expect(validarNota({ ...base, modelo: 65, dest: undefined, frete: "1", pagamento: "90" })).toHaveLength(2);
  });
  it("barra consumidor de outro estado (DIFAL)", () => expect(validarNota({ ...base, dest: { ...base.dest!, uf: "MG" } }).join()).toMatch(/DIFAL/));
  it("barra item sem tributação", () => expect(validarNota({ ...base, itens: [{ ...base.itens[0], csosn: "" }] })).toEqual(["Produto 1: sem tributação cadastrada."]));
  it("aponta NCM, quantidade e valor errados", () => {
    const e = validarNota({ ...base, itens: [{ ...base.itens[0], ncm: "123", quantidade: 1.5, valorUnitCentavos: 0 }] });
    expect(e).toHaveLength(3);
  });
});

describe("XML assinado no XSD oficial", () => {
  it("NF-e de homologação: nome do destinatário trocado, assinatura válida, dentro do XSD", async () => {
    const { chave, xml } = montarNfe(base);
    expect(xml).toContain(`<xNome>${HOMOLOG_DEST}</xNome>`);
    expect(xml).toContain("<vNF>149.90</vNF>");
    expect(xml).toContain("<card><tpIntegra>2</tpIntegra></card>");
    // Tributação de cada produto: 102/49 no primeiro; 300/07 com IPI 53 e GTIN no segundo.
    expect(xml).toContain("<cEAN>SEM GTIN</cEAN>");
    expect(xml).toContain("<cEAN>7891234567895</cEAN>");
    expect(xml).toContain("<CSOSN>102</CSOSN></ICMSSN102></ICMS><PIS><PISOutr><CST>49</CST>");
    expect(xml).toContain("<CSOSN>300</CSOSN></ICMSSN102></ICMS><IPI><cEnq>999</cEnq><IPINT><CST>53</CST></IPINT></IPI><PIS><PISNT><CST>07</CST></PISNT></PIS><COFINS><COFINSNT><CST>07</CST></COFINSNT></COFINS>");
    const assinado = assinarNfe(xml, "infNFe");
    expect(assinado).toContain(`<Reference URI="#NFe${chave}">`);
    expect(assinado).toMatch(/<\/infNFe><Signature xmlns="http:\/\/www.w3.org\/2000\/09\/xmldsig#">/);
    expect(confere(assinado)).toBe(true);
    expect(await xsd(assinado, "nfe_v4.00.xsd")).toEqual([]);
  }, 30_000);

  it("NFC-e sem cliente, com QR Code v3: 1º item trocado, dentro do XSD", async () => {
    const d = { ...base, modelo: 65 as const, dest: undefined, pagamento: "01" as const };
    const { chave, xml } = montarNfe(d);
    expect(xml).toContain(`<xProd>${HOMOLOG_ITEM}</xProd>`);
    expect(xml).not.toContain("<dhSaiEnt>");
    expect(xml).not.toContain("<IPI>"); // NFC-e não leva IPI
    const assinado = assinarNfe(xml, "infNFe").replace("<Signature", `${infNFeSupl(chave, 2)}<Signature`);
    expect(confere(assinado)).toBe(true);
    expect(await xsd(assinado, "nfe_v4.00.xsd")).toEqual([]);
  }, 30_000);

  it("cancelamento e carta de correção dentro do XSD", async () => {
    const chave = montarChave(base);
    const quando = new Date();
    const canc = assinarNfe(montarEvento({ ambiente: 2, chave, quando, evento: { tipo: "cancelamento", nProt: "135260000000001", justificativa: "Cliente desistiu da compra" } }), "infEvento");
    const cce = assinarNfe(montarEvento({ ambiente: 2, chave, quando, evento: { tipo: "cce", seq: 2, correcao: "Numero da casa do cliente e 10" } }), "infEvento");
    expect(cce).toContain(`Id="ID110110${chave}02"`);
    expect(confere(canc) && confere(cce)).toBe(true);
    const lote = (ev: string) => `<envEvento xmlns="http://www.portalfiscal.inf.br/nfe" versao="1.00"><idLote>1</idLote>${ev}</envEvento>`;
    expect(await xsd(lote(canc), "envEventoCancNFe_v1.00.xsd")).toEqual([]);
    expect(await xsd(lote(cce), "envCCe_v1.00.xsd")).toEqual([]);
  }, 30_000);
});
