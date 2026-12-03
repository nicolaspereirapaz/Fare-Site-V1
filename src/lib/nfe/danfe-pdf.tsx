/** DANFE (A4, NF-e) e DANFCE (bobina de 80 mm, NFC-e) com @react-pdf/renderer, a mesma lib do DANFSe. */
import { Document, Image, Page, renderToBuffer, StyleSheet, Text, View } from "@react-pdf/renderer";
import QRCode from "qrcode";
import { chaveFormatada, code128c, type Danfe } from "./danfe";

const B = { fontFamily: "Helvetica-Bold" } as const;
const s = StyleSheet.create({
  page: { padding: 14, fontFamily: "Helvetica", fontSize: 7, color: "#000" },
  linha: { flexDirection: "row" },
  caixa: { borderWidth: 0.5, borderColor: "#000", paddingHorizontal: 2, paddingVertical: 1, minHeight: 20 },
  rot: { fontSize: 5 },
  val: { fontSize: 8, marginTop: 1 },
  secao: { ...B, fontSize: 6, marginTop: 4, marginBottom: 1 },
  marca: { position: "absolute", top: 330, left: 40, right: 40, textAlign: "center", fontSize: 50, color: "#999", opacity: 0.35, transform: "rotate(-30deg)", ...B },
  th: { ...B, fontSize: 5, borderWidth: 0.5, borderColor: "#000", padding: 1, textAlign: "center" },
  td: { fontSize: 6, borderLeftWidth: 0.5, borderRightWidth: 0.5, borderBottomWidth: 0.25, borderColor: "#000", padding: 1 },
});

function Cx({ r, v, w, alinhar = "left", grande }: { r: string; v?: string; w: number | string; alinhar?: "left" | "right" | "center"; grande?: boolean }) {
  return (
    <View style={[s.caixa, typeof w === "number" ? { flexGrow: w, flexBasis: 0 } : { width: w }]}>
      <Text style={s.rot}>{r}</Text>
      <Text style={[s.val, { textAlign: alinhar }, grande ? { ...B, fontSize: 9 } : {}]}>{v ?? ""}</Text>
    </View>
  );
}

function Barras({ chave, largura, altura }: { chave: string; largura: number; altura: number }) {
  const larguras = code128c(chave);
  const modulo = largura / larguras.reduce((a, b) => a + b, 0);
  return (
    <View style={[s.linha, { height: altura, width: largura }]}>
      {larguras.map((m, i) => <View key={i} style={{ width: m * modulo, height: altura, backgroundColor: i % 2 === 0 ? "#000" : "#fff" }} />)}
    </View>
  );
}

const marcaDagua = (d: Danfe, cancelada?: boolean) => (cancelada ? "CANCELADA" : d.ambiente === 2 ? "SEM VALOR FISCAL" : null);

/** Colunas da tabela de produtos: rótulo, largura (pt) e campo. */
const COLUNAS: Array<[string, number, keyof Danfe["itens"][number] | null, "left" | "right" | "center"]> = [
  ["CÓDIGO", 40, "codigo", "left"], ["DESCRIÇÃO DO PRODUTO / SERVIÇO", 0, "descricao", "left"], ["NCM/SH", 34, "ncm", "center"], ["CSOSN", 22, "csosn", "center"],
  ["CFOP", 20, "cfop", "center"], ["UN", 18, "un", "center"], ["QUANT", 30, "qtd", "right"], ["VALOR UNIT", 38, "vUnit", "right"], ["VALOR TOTAL", 40, "vTotal", "right"],
  ["BC ICMS", 28, null, "right"], ["VALOR ICMS", 26, null, "right"], ["VALOR IPI", 24, null, "right"], ["ALÍQ ICMS", 22, null, "right"], ["ALÍQ IPI", 20, null, "right"],
];
const largura = (w: number) => (w ? { width: w } : { flexGrow: 1, flexBasis: 0 });

function DanfeA4({ d, cancelada }: { d: Danfe; cancelada?: boolean }) {
  const marca = marcaDagua(d, cancelada);
  const dest = d.dest;
  return (
    <Page size="A4" style={s.page}>
      {/* Canhoto */}
      <View style={s.linha}>
        <View style={{ flexGrow: 1 }}>
          <View style={[s.caixa, { minHeight: 16 }]}><Text style={s.rot}>RECEBEMOS DE {d.emit.nome} OS PRODUTOS E/OU SERVIÇOS CONSTANTES DA NOTA FISCAL ELETRÔNICA INDICADA AO LADO. EMISSÃO: {d.emissao} VALOR TOTAL: R$ {d.totais.vNF} DESTINATÁRIO: {dest?.nome}</Text></View>
          <View style={s.linha}><Cx r="DATA DE RECEBIMENTO" w="25%" /><Cx r="IDENTIFICAÇÃO E ASSINATURA DO RECEBEDOR" w="75%" /></View>
        </View>
        <View style={[s.caixa, { width: 90, alignItems: "center", justifyContent: "center" }]}>
          <Text style={{ ...B, fontSize: 10 }}>NF-e</Text><Text style={B}>Nº {d.numero}</Text><Text style={B}>SÉRIE {d.serie}</Text>
        </View>
      </View>
      <View style={{ borderBottomWidth: 0.5, borderStyle: "dashed", marginVertical: 5 }} />

      {/* Cabeçalho */}
      <View style={s.linha}>
        <View style={[s.caixa, { width: 220, minHeight: 90, alignItems: "center", justifyContent: "center" }]}>
          <Text style={{ ...B, fontSize: 10, textAlign: "center" }}>{d.emit.nome}</Text>
          <Text style={{ marginTop: 4, textAlign: "center" }}>{d.emit.endereco}</Text>
          <Text style={{ textAlign: "center" }}>{d.emit.cidade}</Text>
          <Text style={{ textAlign: "center" }}>Fone: {d.emit.fone}</Text>
        </View>
        <View style={[s.caixa, { width: 90, alignItems: "center" }]}>
          <Text style={{ ...B, fontSize: 12 }}>DANFE</Text>
          <Text style={{ fontSize: 6, textAlign: "center" }}>Documento Auxiliar da Nota Fiscal Eletrônica</Text>
          <Text style={{ fontSize: 6, marginTop: 4 }}>0 - ENTRADA</Text>
          <View style={s.linha}><Text style={{ fontSize: 6 }}>1 - SAÍDA  </Text><Text style={[B, { borderWidth: 0.5, paddingHorizontal: 3 }]}>1</Text></View>
          <Text style={[B, { marginTop: 4 }]}>Nº {d.numero}</Text>
          <Text style={B}>SÉRIE {d.serie}</Text>
          <Text render={({ pageNumber, totalPages }) => `FOLHA ${pageNumber}/${totalPages}`} />
        </View>
        <View style={[s.caixa, { flexGrow: 1, flexBasis: 0, alignItems: "center" }]}>
          <View style={{ marginTop: 3 }}><Barras altura={30} chave={d.chave} largura={240} /></View>
          <Text style={[s.rot, { marginTop: 3, alignSelf: "flex-start" }]}>CHAVE DE ACESSO</Text>
          <Text style={{ ...B, fontSize: 8 }}>{chaveFormatada(d.chave)}</Text>
          <Text style={{ fontSize: 6, textAlign: "center", marginTop: 3 }}>Consulta de autenticidade no portal nacional da NF-e www.nfe.fazenda.gov.br/portal ou no site da Sefaz Autorizadora</Text>
        </View>
      </View>
      <View style={s.linha}><Cx r="NATUREZA DA OPERAÇÃO" v={d.natOp} w={1} /><Cx r="PROTOCOLO DE AUTORIZAÇÃO DE USO" v={d.protocolo ?? "NÃO AUTORIZADA"} w="45%" /></View>
      <View style={s.linha}><Cx r="INSCRIÇÃO ESTADUAL" v={d.emit.ie} w={1} /><Cx r="INSCRIÇÃO ESTADUAL DO SUBST. TRIBUT." w={1} /><Cx r="CNPJ" v={d.emit.cnpj} w={1} /></View>

      <Text style={s.secao}>DESTINATÁRIO / REMETENTE</Text>
      <View style={s.linha}><Cx r="NOME / RAZÃO SOCIAL" v={dest?.nome} w={1} /><Cx r="CNPJ / CPF" v={dest?.doc} w="22%" /><Cx r="DATA DA EMISSÃO" v={d.emissao.slice(0, 10)} w="15%" /></View>
      <View style={s.linha}><Cx r="ENDEREÇO" v={dest?.endereco} w={1} /><Cx r="BAIRRO / DISTRITO" v={dest?.bairro} w="22%" /><Cx r="CEP" v={dest?.cep} w="10%" /><Cx r="DATA DA SAÍDA" v={d.emissao.slice(0, 10)} w="15%" /></View>
      <View style={s.linha}><Cx r="MUNICÍPIO" v={dest?.cidade} w={1} /><Cx r="UF" v={dest?.uf} w="6%" /><Cx r="FONE / FAX" v={dest?.fone} w="16%" /><Cx r="INSCRIÇÃO ESTADUAL" v={dest?.ie} w="16%" /><Cx r="HORA DA SAÍDA" v={d.emissao.slice(-8)} w="15%" /></View>

      <Text style={s.secao}>CÁLCULO DO IMPOSTO</Text>
      <View style={s.linha}>
        <Cx alinhar="right" r="BASE DE CÁLC. DO ICMS" v={d.totais.vBC} w={1} /><Cx alinhar="right" r="VALOR DO ICMS" v={d.totais.vICMS} w={1} />
        <Cx alinhar="right" r="BASE DE CÁLC. ICMS S.T." v={d.totais.vBCST} w={1} /><Cx alinhar="right" r="VALOR DO ICMS SUBST." v={d.totais.vST} w={1} />
        <Cx alinhar="right" r="VALOR TOTAL DOS PRODUTOS" v={d.totais.vProd} w={1} />
      </View>
      <View style={s.linha}>
        <Cx alinhar="right" r="VALOR DO FRETE" v={d.totais.vFrete} w={1} /><Cx alinhar="right" r="VALOR DO SEGURO" v={d.totais.vSeg} w={1} />
        <Cx alinhar="right" r="DESCONTO" v={d.totais.vDesc} w={1} /><Cx alinhar="right" r="OUTRAS DESPESAS" v={d.totais.vOutro} w={1} />
        <Cx alinhar="right" r="VALOR DO IPI" v={d.totais.vIPI} w={1} /><Cx alinhar="right" grande r="VALOR TOTAL DA NOTA" v={d.totais.vNF} w={1} />
      </View>

      <Text style={s.secao}>TRANSPORTADOR / VOLUMES TRANSPORTADOS</Text>
      <View style={s.linha}><Cx r="FRETE POR CONTA" v={d.frete} w="35%" /><Cx r="RAZÃO SOCIAL" w={1} /></View>

      <Text style={s.secao}>DADOS DOS PRODUTOS / SERVIÇOS</Text>
      <View fixed style={s.linha}>{COLUNAS.map(([r, w]) => <Text key={r} style={[s.th, largura(w)]}>{r}</Text>)}</View>
      {d.itens.map((it, i) => (
        <View key={i} style={s.linha} wrap={false}>
          {COLUNAS.map(([r, w, k, a]) => <Text key={r} style={[s.td, largura(w), { textAlign: a }]}>{k ? it[k] : "0,00"}</Text>)}
        </View>
      ))}

      <Text style={s.secao}>DADOS ADICIONAIS</Text>
      <View style={s.linha} wrap={false}>
        <View style={[s.caixa, { flexGrow: 1, flexBasis: 0, minHeight: 60 }]}><Text style={s.rot}>INFORMAÇÕES COMPLEMENTARES</Text><Text style={{ fontSize: 6, marginTop: 2 }}>{d.infCpl}</Text></View>
        <View style={[s.caixa, { width: 170 }]}><Text style={s.rot}>RESERVADO AO FISCO</Text></View>
      </View>
      {marca ? <Text fixed style={s.marca}>{marca}</Text> : null}
    </Page>
  );
}

const c = StyleSheet.create({
  page: { paddingVertical: 10, paddingHorizontal: 8, fontFamily: "Helvetica", fontSize: 7, color: "#000" },
  centro: { textAlign: "center" },
  traco: { borderBottomWidth: 0.5, borderStyle: "dashed", marginVertical: 4 },
  linha: { flexDirection: "row", justifyContent: "space-between" },
});

function Danfce({ d, qr, cancelada }: { d: Danfe; qr: string; cancelada?: boolean }) {
  // Bobina: uma página só, da altura do conteúdo (com folga; se faltar, o react-pdf abriria outra página).
  const altura = 400 + d.itens.length * 24 + (d.dest ? 20 : 0);
  return (
    <Page size={[226, altura]} style={c.page}>
      <Text style={[c.centro, B, { fontSize: 8 }]}>{d.emit.nome}</Text>
      <Text style={c.centro}>CNPJ {d.emit.cnpj}  IE {d.emit.ie}</Text>
      <Text style={c.centro}>{d.emit.endereco}</Text>
      <Text style={c.centro}>{d.emit.cidade}</Text>
      <View style={c.traco} />
      <Text style={[c.centro, B]}>Documento Auxiliar da Nota Fiscal de Consumidor Eletrônica</Text>
      <View style={c.traco} />
      <View style={c.linha}><Text style={B}>Código / Descrição</Text><Text style={B}>Qtde Un x Vl Unit = Vl Total</Text></View>
      {d.itens.map((it, i) => (
        <View key={i} style={{ marginTop: 2 }}>
          <Text>{it.codigo} {it.descricao}</Text>
          <Text style={{ textAlign: "right" }}>{it.qtd} {it.un} x {it.vUnit} = {it.vTotal}</Text>
        </View>
      ))}
      <View style={c.traco} />
      <View style={c.linha}><Text>Qtde. total de itens</Text><Text>{d.itens.length}</Text></View>
      <View style={c.linha}><Text style={B}>Valor total R$</Text><Text style={B}>{d.totais.vNF}</Text></View>
      <View style={c.linha}><Text style={B}>FORMA PAGAMENTO</Text><Text style={B}>VALOR PAGO R$</Text></View>
      {d.pagamentos.map((p, i) => <View key={i} style={c.linha}><Text>{p.forma}</Text><Text>{p.valor}</Text></View>)}
      {d.troco ? <View style={c.linha}><Text>Troco R$</Text><Text>{d.troco}</Text></View> : null}
      <View style={c.traco} />
      <Text style={[c.centro, B]}>Consulte pela Chave de Acesso em</Text>
      <Text style={c.centro}>{d.urlConsulta}</Text>
      <Text style={[c.centro, { fontSize: 6.5, marginTop: 2 }]}>{chaveFormatada(d.chave)}</Text>
      <View style={c.traco} />
      <Text style={[c.centro, B]}>CONSUMIDOR</Text>
      <Text style={c.centro}>{d.dest?.doc ? `${d.dest.doc.length > 14 ? "CNPJ" : "CPF"}: ${d.dest.doc}${d.dest.nome ? ` - ${d.dest.nome}` : ""}` : "CONSUMIDOR NÃO IDENTIFICADO"}</Text>
      <View style={c.traco} />
      <Text style={[c.centro, B]}>NFC-e nº {d.numero}  Série {d.serie}  {d.emissao}</Text>
      <Text style={c.centro}>Protocolo de autorização: {d.protocolo ?? "NÃO AUTORIZADA"}</Text>
      {d.ambiente === 2 ? <Text style={[c.centro, B, { marginTop: 3 }]}>EMITIDA EM AMBIENTE DE HOMOLOGAÇÃO - SEM VALOR FISCAL</Text> : null}
      {cancelada ? <Text style={[c.centro, B, { marginTop: 3, fontSize: 10 }]}>NOTA CANCELADA</Text> : null}
      {/* eslint-disable-next-line jsx-a11y/alt-text -- Image do react-pdf não tem alt */}
      <Image src={qr} style={{ width: 120, height: 120, alignSelf: "center", marginTop: 6 }} />
    </Page>
  );
}

export async function gerarDanfe(d: Danfe, opcoes: { cancelada?: boolean } = {}): Promise<Buffer> {
  if (d.modelo === 65) {
    const qr = await QRCode.toDataURL(d.qrCode ?? d.chave, { margin: 0, width: 360, errorCorrectionLevel: "M" });
    return renderToBuffer(<Document title={`NFC-e ${d.chave}`}><Danfce cancelada={opcoes.cancelada} d={d} qr={qr} /></Document>);
  }
  return renderToBuffer(<Document title={`NF-e ${d.chave}`}><DanfeA4 cancelada={opcoes.cancelada} d={d} /></Document>);
}
