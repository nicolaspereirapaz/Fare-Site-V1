import type { DatabaseSync } from "node:sqlite";
import { database } from "@/lib/auth";
import type { ProdutoNfe } from "./planilha";

/** Notas de produto (NF-e 55 e NFC-e 65) no banco do site. Migração idempotente no primeiro acesso, como o resto do site. */
let migrado = false;
function banco(): DatabaseSync {
  if (migrado) return database;
  database.exec(`
    CREATE TABLE IF NOT EXISTS fare_nfe_notas (
      id INTEGER PRIMARY KEY,
      modelo INTEGER NOT NULL,
      ambiente INTEGER NOT NULL,
      serie TEXT NOT NULL,
      numero INTEGER NOT NULL,
      status TEXT NOT NULL,
      chave TEXT UNIQUE,
      valor_centavos INTEGER NOT NULL,
      dest_nome TEXT,
      resumo TEXT NOT NULL,
      n_prot TEXT,
      xml TEXT,
      xml_cancelamento TEXT,
      cce_seq INTEGER NOT NULL DEFAULT 0,
      xml_cce TEXT,
      emitida_por TEXT,
      criado_em TEXT NOT NULL,
      UNIQUE (modelo, ambiente, serie, numero)
    );
    CREATE TABLE IF NOT EXISTS fare_nfe_produtos (
      codigo TEXT PRIMARY KEY,
      barras TEXT NOT NULL,
      dados TEXT NOT NULL,
      busca TEXT NOT NULL,
      problema TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS fare_nfe_produtos_barras ON fare_nfe_produtos (barras);`);
  migrado = true;
  return database;
}

type NovaNota = { modelo: number; ambiente: number; serie: string; valorCentavos: number; destNome?: string; resumo: string; emitidaPor?: string };

/** Reserva o próximo número antes de enviar: dois envios nunca usam o mesmo número. */
export function reservarNumero(n: NovaNota) {
  const d = banco();
  d.exec("BEGIN IMMEDIATE");
  try {
    const { proximo } = d.prepare("SELECT COALESCE(MAX(numero), 0) + 1 AS proximo FROM fare_nfe_notas WHERE modelo = ? AND ambiente = ? AND serie = ?").get(n.modelo, n.ambiente, n.serie) as { proximo: number };
    const { lastInsertRowid } = d.prepare(
      "INSERT INTO fare_nfe_notas (modelo, ambiente, serie, numero, status, valor_centavos, dest_nome, resumo, emitida_por, criado_em) VALUES (?, ?, ?, ?, 'enviando', ?, ?, ?, ?, ?)",
    ).run(n.modelo, n.ambiente, n.serie, proximo, n.valorCentavos, n.destNome ?? null, n.resumo, n.emitidaPor ?? null, new Date().toISOString());
    d.exec("COMMIT");
    return { id: Number(lastInsertRowid), numero: proximo };
  } catch (e) {
    d.exec("ROLLBACK");
    throw e;
  }
}

/** Guarda a nota assinada antes de enviar: se a resposta se perder, a chave serve para consultar. */
export function guardarEnvio(id: number, chave: string, xmlAssinado: string) {
  banco().prepare("UPDATE fare_nfe_notas SET chave = ?, xml = ? WHERE id = ?").run(chave, xmlAssinado, id);
}

export function marcarAutorizada(id: number, nProt: string | undefined, xmlProc: string) {
  banco().prepare("UPDATE fare_nfe_notas SET status = 'autorizada', n_prot = ?, xml = ? WHERE id = ?").run(nProt ?? null, xmlProc, id);
}

/** Denegada: o número fica gasto, mas a nota não vale. */
export function marcarDenegada(id: number, xmlProc: string) {
  banco().prepare("UPDATE fare_nfe_notas SET status = 'denegada', xml = ? WHERE id = ?").run(xmlProc, id);
}

/**
 * Rejeitada: a nota não existe na SEFAZ, então o número volta a ficar livre.
 * Se já saiu nota depois, fica um buraco na numeração: em SP isso não se inutiliza mais (Ajuste SINIEF 40/2026, NT 2023.002 v1.02; a SEFAZ responde 998).
 */
export function liberarNumero(id: number) {
  banco().prepare("DELETE FROM fare_nfe_notas WHERE id = ?").run(id);
}

/** Sem resposta e sem confirmação: o número fica preso até conferir na SEFAZ. */
export function marcarIncerta(id: number) {
  banco().prepare("UPDATE fare_nfe_notas SET status = 'incerta' WHERE id = ?").run(id);
}

export function marcarCancelada(chave: string, xmlEvento: string) {
  banco().prepare("UPDATE fare_nfe_notas SET status = 'cancelada', xml_cancelamento = ? WHERE chave = ?").run(xmlEvento, chave);
}

export function salvarCce(chave: string, seq: number, xmlEvento: string) {
  banco().prepare("UPDATE fare_nfe_notas SET cce_seq = ?, xml_cce = ? WHERE chave = ?").run(seq, xmlEvento, chave);
}

export type NotaNfe = {
  id: number; modelo: number; ambiente: number; serie: string; numero: number; status: string; chave: string | null;
  valor_centavos: number; dest_nome: string | null; resumo: string; n_prot: string | null; cce_seq: number; emitida_por: string | null; criado_em: string;
};
const COLUNAS = "id, modelo, ambiente, serie, numero, status, chave, valor_centavos, dest_nome, resumo, n_prot, cce_seq, emitida_por, criado_em";

export function notaPorChave(chave: string) {
  return banco().prepare(`SELECT ${COLUNAS}, xml, xml_cancelamento, xml_cce FROM fare_nfe_notas WHERE chave = ?`).get(chave) as
    | (NotaNfe & { xml: string | null; xml_cancelamento: string | null; xml_cce: string | null })
    | undefined;
}

export function ultimasNotas(limite = 50) {
  return banco().prepare(`SELECT ${COLUNAS} FROM fare_nfe_notas ORDER BY id DESC LIMIT ?`).all(limite) as NotaNfe[];
}

/** Busca sem acento e sem caixa. */
const dobra = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Troca o cadastro inteiro pelo da planilha (produto que saiu da planilha sai do cadastro). */
export function substituirProdutos(produtos: ProdutoNfe[]) {
  const d = banco();
  d.exec("BEGIN IMMEDIATE");
  try {
    d.exec("DELETE FROM fare_nfe_produtos");
    const ins = d.prepare("INSERT OR REPLACE INTO fare_nfe_produtos (codigo, barras, dados, busca, problema) VALUES (?, ?, ?, ?, ?)");
    for (const p of produtos) ins.run(p.codigo, p.barras, JSON.stringify(p), dobra(`${p.codigo} ${p.barras} ${p.descricao}`), p.problema);
    d.exec("COMMIT");
  } catch (e) {
    d.exec("ROLLBACK");
    throw e;
  }
}

/** Pelo código interno; se não houver, pelo código de barras (a loja usa os dois). */
export function produtoPorCodigo(codigo: string): ProdutoNfe | undefined {
  const d = banco();
  const row = (d.prepare("SELECT dados FROM fare_nfe_produtos WHERE codigo = ?").get(codigo) ?? d.prepare("SELECT dados FROM fare_nfe_produtos WHERE barras = ? LIMIT 1").get(codigo)) as { dados: string } | undefined;
  return row ? (JSON.parse(row.dados) as ProdutoNfe) : undefined;
}

export function buscarProdutos(texto: string, limite = 15): ProdutoNfe[] {
  const t = dobra(texto.trim());
  if (!t) return [];
  const exato = produtoPorCodigo(texto.trim());
  const rows = banco().prepare("SELECT dados FROM fare_nfe_produtos WHERE busca LIKE ? ORDER BY problema != '', codigo LIMIT ?").all(`%${t.replace(/[%_]/g, "")}%`, limite) as { dados: string }[];
  const lista = rows.map((r) => JSON.parse(r.dados) as ProdutoNfe);
  return exato ? [exato, ...lista.filter((p) => p.codigo !== exato.codigo)] : lista;
}

export function resumoProdutos() {
  return banco().prepare("SELECT COUNT(*) AS total, SUM(problema != '') AS comProblema FROM fare_nfe_produtos").get() as { total: number; comProblema: number | null };
}
