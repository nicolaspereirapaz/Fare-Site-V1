import { appendFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { ORDERS_DIR } from "./config";

/**
 * O que a cópia do oraculo (D:\Digital) precisa repetir, porque ela só baixa arquivo novo: sem isto, pasta renomeada
 * (orçamento virou pedido, nome do cliente mudou) vira uma segunda pasta e o tamanho trocado no reenvio fica junto do novo.
 * Uma linha por mudança em <pasta dos pedidos>/.mudancas.tsv, na ordem: "ren<TAB>de<TAB>para" (pasta) ou "del<TAB>arquivo".
 * Caminhos relativos à pasta dos pedidos, com "/". O oraculo lê pelo número da linha (fare-sync-serve changes N).
 */
export const CHANGES_FILE = ".mudancas.tsv";

export type OrderChange = readonly ["ren", string, string] | readonly ["del", string];

export function recordOrderChanges(changes: readonly OrderChange[], base = ORDERS_DIR) {
  const relative = (file: string) => {
    const rel = path.relative(base, file);
    return rel && !rel.startsWith("..") && !path.isAbsolute(rel) ? rel.split(path.sep).join("/") : null;
  };
  const lines = changes.flatMap(([kind, ...files]) => {
    const rels = files.map(relative);
    return rels.every(Boolean) ? [[kind, ...rels].join("\t")] : [];
  });
  if (!lines.length) return;
  // Falhar aqui não desfaz a mudança no site: no pior caso o D:\Digital fica mesclado, como antes.
  try { appendFileSync(path.join(base, CHANGES_FILE), `${lines.join("\n")}\n`); } catch (error) {
    console.error("[pastas] não anotou a mudança para o oraculo:", error instanceof Error ? error.message : error);
  }
}

/** Todos os arquivos dentro de `dir`. */
export const filesUnder = (dir: string) =>
  readdirSync(dir, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => path.join(entry.parentPath, entry.name));
