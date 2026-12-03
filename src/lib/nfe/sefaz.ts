/** Fala com os webservices da SEFAZ-SP (NF-e e NFC-e 4.00, SOAP 1.2 com o certificado A1 da NFS-e). */
import https from "node:https";
import { SignedXml } from "xml-crypto";
import { certificado } from "@/lib/nfse/sefin";
import { RAIZES_ICP_BRASIL } from "./icp";
import type { Modelo } from "./nfe";

export function ambienteNfe(): 1 | 2 {
  return process.env.NFE_AMBIENTE === "1" ? 1 : 2;
}

const BASE = {
  55: { 1: "https://nfe.fazenda.sp.gov.br/ws", 2: "https://homologacao.nfe.fazenda.sp.gov.br/ws" },
  65: { 1: "https://nfce.fazenda.sp.gov.br/ws", 2: "https://homologacao.nfce.fazenda.sp.gov.br/ws" },
} as const;

type Servico = "NFeAutorizacao4" | "NFeRetAutorizacao4" | "NFeConsultaProtocolo4" | "NFeRecepcaoEvento4";
const NS = "http://www.portalfiscal.inf.br/nfe";

/** Assinatura XMLDSig envelopada no infNFe ou infEvento. A NF-e 4.00 ainda exige RSA-SHA1. */
export function assinarNfe(xml: string, grupo: "infNFe" | "infEvento") {
  const { key, cert } = certificado();
  const sig = new SignedXml({
    privateKey: key,
    publicCert: cert,
    signatureAlgorithm: "http://www.w3.org/2000/09/xmldsig#rsa-sha1",
    canonicalizationAlgorithm: "http://www.w3.org/TR/2001/REC-xml-c14n-20010315",
  });
  sig.addReference({
    xpath: `//*[local-name(.)='${grupo}']`,
    transforms: ["http://www.w3.org/2000/09/xmldsig#enveloped-signature", "http://www.w3.org/TR/2001/REC-xml-c14n-20010315"],
    digestAlgorithm: "http://www.w3.org/2000/09/xmldsig#sha1",
  });
  sig.computeSignature(xml, { location: { reference: `//*[local-name(.)='${grupo}']`, action: "after" } });
  return sig.getSignedXml();
}

/** SOAP 1.2 com mTLS. A SEFAZ-SP só fala TLS 1.2 e usa cadeia ICP-Brasil, que o Node não conhece. */
function soap(modelo: Modelo, ambiente: 1 | 2, servico: Servico, corpo: string): Promise<string> {
  const { key, cert } = certificado();
  const envelope =
    `<?xml version="1.0" encoding="utf-8"?><soap12:Envelope xmlns:soap12="http://www.w3.org/2003/05/soap-envelope"><soap12:Body>` +
    `<nfeDadosMsg xmlns="http://www.portalfiscal.inf.br/nfe/wsdl/${servico}">${corpo}</nfeDadosMsg></soap12:Body></soap12:Envelope>`;
  const dados = Buffer.from(envelope, "utf8");
  return new Promise((resolve, reject) => {
    const req = https.request(
      `${BASE[modelo][ambiente]}/${servico.toLowerCase()}.asmx`,
      {
        method: "POST",
        key,
        cert,
        ca: RAIZES_ICP_BRASIL,
        maxVersion: "TLSv1.2",
        timeout: 60_000,
        headers: { "Content-Type": "application/soap+xml; charset=utf-8", "Content-Length": dados.length },
      },
      (res) => {
        const partes: Buffer[] = [];
        res.on("data", (p: Buffer) => partes.push(p));
        res.on("end", () => {
          const texto = Buffer.concat(partes).toString("utf8");
          if (res.statusCode === 200) resolve(texto);
          else reject(new Error(`SEFAZ respondeu HTTP ${res.statusCode}: ${texto.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 200)}`));
        });
      },
    );
    req.on("timeout", () => req.destroy(new Error("Tempo esgotado falando com a SEFAZ.")));
    req.on("error", reject);
    req.end(dados);
  });
}

export const campo = (xml: string, nome: string) => xml.match(new RegExp(`<${nome}>([^<]*)</${nome}>`))?.[1];
const bloco = (xml: string, nome: string) => xml.match(new RegExp(`<${nome}[\\s>][\\s\\S]*?</${nome}>`))?.[0];

/** Situação de uma nota: protNFe vem quando a SEFAZ já julgou a nota (autorizada, rejeitada ou denegada). */
export type Retorno = { cStat: string; xMotivo: string; protNFe?: string; nRec?: string };

function retornoNota(xml: string): Retorno {
  const protNFe = bloco(xml, "protNFe");
  const semProt = protNFe ? xml.replace(protNFe, "") : xml;
  return { cStat: campo(semProt, "cStat") ?? "", xMotivo: campo(semProt, "xMotivo") ?? "Resposta sem motivo.", protNFe, nRec: campo(semProt, "nRec") };
}

export function situacaoProt(protNFe: string) {
  return { cStat: campo(protNFe, "cStat") ?? "", xMotivo: campo(protNFe, "xMotivo") ?? "", nProt: campo(protNFe, "nProt") };
}

/** Envio síncrono (indSinc 1): com cStat 104 a resposta já traz o protNFe. */
export async function autorizar(modelo: Modelo, ambiente: 1 | 2, nfeAssinada: string, idLote: number) {
  const corpo = `<enviNFe xmlns="${NS}" versao="4.00"><idLote>${idLote}</idLote><indSinc>1</indSinc>${nfeAssinada}</enviNFe>`;
  return retornoNota(await soap(modelo, ambiente, "NFeAutorizacao4", corpo));
}

/** Lote recebido para processar depois (cStat 103): busca o resultado pelo recibo. */
export async function consultarRecibo(modelo: Modelo, ambiente: 1 | 2, nRec: string) {
  const corpo = `<consReciNFe xmlns="${NS}" versao="4.00"><tpAmb>${ambiente}</tpAmb><nRec>${nRec}</nRec></consReciNFe>`;
  return retornoNota(await soap(modelo, ambiente, "NFeRetAutorizacao4", corpo));
}

/** Situação da nota pela chave: 100 autorizada (com protNFe), 217 não existe, 101/135/155 cancelada. */
export async function consultarChave(modelo: Modelo, ambiente: 1 | 2, chave: string) {
  const corpo = `<consSitNFe xmlns="${NS}" versao="4.00"><tpAmb>${ambiente}</tpAmb><xServ>CONSULTAR</xServ><chNFe>${chave}</chNFe></consSitNFe>`;
  return retornoNota(await soap(modelo, ambiente, "NFeConsultaProtocolo4", corpo));
}

/** Evento assinado. 135/136/155 = registrado; retEvento volta para guardar junto do evento. */
export async function enviarEvento(modelo: Modelo, ambiente: 1 | 2, eventoAssinado: string, idLote: number) {
  const corpo = `<envEvento xmlns="${NS}" versao="1.00"><idLote>${idLote}</idLote>${eventoAssinado}</envEvento>`;
  const xml = await soap(modelo, ambiente, "NFeRecepcaoEvento4", corpo);
  const retEvento = bloco(xml, "retEvento");
  const fonte = retEvento ?? xml;
  return { cStat: campo(fonte, "cStat") ?? "", xMotivo: campo(fonte, "xMotivo") ?? "Resposta sem motivo.", nProt: campo(fonte, "nProt"), retEvento };
}

/** nfeProc = nota assinada + protocolo: é o XML que se guarda 5 anos e se manda ao cliente. */
export const nfeProc = (nfe: string, protNFe: string) => `<?xml version="1.0" encoding="UTF-8"?><nfeProc xmlns="${NS}" versao="4.00">${nfe}${protNFe}</nfeProc>`;
export const procEvento = (evento: string, retEvento: string) =>
  `<?xml version="1.0" encoding="UTF-8"?><procEventoNFe xmlns="${NS}" versao="1.00">${evento}${retEvento}</procEventoNFe>`;
