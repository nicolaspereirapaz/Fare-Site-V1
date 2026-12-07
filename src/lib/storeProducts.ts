import type { DatabaseSync } from "node:sqlite";
import { isMockupFile, mockupUrl } from "@/lib/backoffice/mockupFiles";
import type { SupplierId } from "@/lib/xbz";

/*
 * Produtos da Loja: o que a Fare tem na prateleira (pronta-entrega), com preço de venda e estoque próprios.
 * Só a equipe vê (aba "Loja" do "Escolha o produto"); nunca vão ao site. Estoque é ajustado à mão no cadastro.
 * No orçamento o id público é "loja-<id>" e o item fica com slug "loja/<id>".
 */

/** sku: código da cor no fornecedor ("19104-AZU"), quando veio do catálogo. */
export type StoreVariant = { label: string; price: number; cost: number; stock: number; imageUrl: string; sku: string };
export type StoreProduct = {
  id: number;
  name: string;
  category: string;
  imageUrl: string;
  /** Fotos extras (além da principal e das fotos das cores), na ordem do cadastro. */
  gallery: string[];
  description: string;
  /** Produto do catálogo de onde foi copiado (vazio = cadastrado do zero). */
  catalogId: string;
  /** Códigos do produto de origem no catálogo (mesmo produto, mesmo código): Fare ("X13045") e fornecedor ("19104"). Vazios = cadastrado do zero. */
  fareCode: string;
  supplier: SupplierId | "";
  supplierCode: string;
  /** Tags internas (ex.: "Laser"): só guardadas, não aparecem em tela. */
  tags: string[];
  variants: StoreVariant[];
  updatedBy: string;
  updatedAt: string;
};
export type StoreProductInput = Omit<StoreProduct, "id" | "updatedBy" | "updatedAt">;

const PUBLIC_PREFIX = "loja-";
const SLUG_PREFIX = "loja/";
export const storePublicId = (id: number) => `${PUBLIC_PREFIX}${id}`;
export const storeIdOf = (publicId: string) => (/^loja-[1-9]\d{0,9}$/.test(publicId) ? Number(publicId.slice(PUBLIC_PREFIX.length)) : null);
export const isStoreSlug = (slug: string) => slug.startsWith(SLUG_PREFIX);
export const storeSlug = (publicId: string) => `${SLUG_PREFIX}${publicId.slice(PUBLIC_PREFIX.length)}`;
export const storePublicIdOfSlug = (slug: string) => `${PUBLIC_PREFIX}${slug.slice(SLUG_PREFIX.length)}`;

const MAX_VARIANTS = 50;
const MAX_GALLERY = 12;
const SUPPLIERS: readonly SupplierId[] = ["xbz", "spot", "asia"];

function ensure(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS fare_store_products (
      id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, category TEXT NOT NULL, image_url TEXT NOT NULL,
      description TEXT NOT NULL, catalog_id TEXT NOT NULL, variants TEXT NOT NULL, updated_by TEXT NOT NULL, updated_at TEXT NOT NULL,
      fare_code TEXT NOT NULL DEFAULT '', supplier TEXT NOT NULL DEFAULT '', supplier_code TEXT NOT NULL DEFAULT '', tags TEXT NOT NULL DEFAULT '[]',
      gallery TEXT NOT NULL DEFAULT '[]'
    );
  `);
  // Tabela criada antes das fotos extras.
  const columns = db.prepare("PRAGMA table_info(fare_store_products)").all() as Array<{ name: string }>;
  if (!columns.some((column) => column.name === "gallery")) db.exec("ALTER TABLE fare_store_products ADD COLUMN gallery TEXT NOT NULL DEFAULT '[]'");
}

type Row = {
  id: number; name: string; category: string; image_url: string; description: string; catalog_id: string; variants: string; updated_by: string; updated_at: string;
  fare_code: string; supplier: string; supplier_code: string; tags: string; gallery: string;
};

const fromRow = (row: Row): StoreProduct => ({
  id: row.id, name: row.name, category: row.category, imageUrl: row.image_url, gallery: JSON.parse(row.gallery || "[]") as string[], description: row.description, catalogId: row.catalog_id,
  fareCode: row.fare_code, supplier: (SUPPLIERS as readonly string[]).includes(row.supplier) ? (row.supplier as SupplierId) : "", supplierCode: row.supplier_code,
  tags: JSON.parse(row.tags || "[]") as string[],
  variants: (JSON.parse(row.variants) as StoreVariant[]).map((variant) => ({ ...variant, sku: variant.sku ?? "" })), updatedBy: row.updated_by, updatedAt: row.updated_at,
});

export function listStoreProducts(db: DatabaseSync): StoreProduct[] {
  ensure(db);
  return (db.prepare("SELECT * FROM fare_store_products ORDER BY name COLLATE NOCASE, id").all() as Row[]).map(fromRow);
}

export function getStoreProduct(db: DatabaseSync, id: number): StoreProduct | null {
  ensure(db);
  const row = db.prepare("SELECT * FROM fare_store_products WHERE id = ?").get(id) as Row | undefined;
  return row ? fromRow(row) : null;
}

function toNumber(value: unknown) {
  if (typeof value === "number") return value;
  const text = String(value ?? "").trim();
  if (!text) return NaN;
  return Number(text.replace(/\./g, (dot, _i, all: string) => (all.includes(",") ? "" : dot)).replace(",", "."));
}

const text = (value: unknown, max: number) => String(value ?? "").trim().slice(0, max);

/** Foto: imagem enviada pela equipe (data/mockups) ou endereço https (copiada do catálogo). Outra coisa = sem foto. */
function imageOf(value: unknown) {
  const url = text(value, 500);
  if (url.startsWith("/api/backoffice/mockups/")) return isMockupFile(url.slice("/api/backoffice/mockups/".length)) ? url : "";
  if (isMockupFile(url)) return mockupUrl(url);
  return /^https:\/\/[^\s"'<>]+$/.test(url) ? url : "";
}

/** Valida o cadastro vindo do navegador (nome, cores com preço de venda, custo opcional e estoque). */
export function parseStoreProduct(raw: unknown): StoreProductInput {
  const body = (raw ?? {}) as Record<string, unknown>;
  const name = text(body.name, 120);
  if (name.length < 2) throw new Error("Informe o nome do produto.");
  const list = Array.isArray(body.variants) ? body.variants : [];
  if (!list.length) throw new Error("Cadastre pelo menos uma cor (ou \"Única\").");
  if (list.length > MAX_VARIANTS) throw new Error(`No máximo ${MAX_VARIANTS} cores por produto.`);
  const seen = new Set<string>();
  const variants = list.map((entry, index) => {
    const item = (entry ?? {}) as Record<string, unknown>;
    const label = text(item.label, 60) || "Única";
    const key = label.toLocaleLowerCase("pt-BR");
    if (seen.has(key)) throw new Error(`Cor "${label}" repetida.`);
    seen.add(key);
    const price = toNumber(item.price);
    if (!(price >= 0.01) || price > 1_000_000) throw new Error(`Cor ${index + 1}: informe o preço de venda.`);
    const costText = String(item.cost ?? "").trim();
    const cost = costText ? toNumber(costText) : 0;
    if (!(cost >= 0) || cost > 1_000_000) throw new Error(`Cor ${index + 1}: custo inválido.`);
    const stock = toNumber(item.stock ?? 0);
    if (!Number.isInteger(stock) || stock < 0 || stock > 10_000_000) throw new Error(`Cor ${index + 1}: estoque inválido (número inteiro).`);
    return { label, price: Math.round(price * 100) / 100, cost: Math.round(cost * 10_000) / 10_000, stock, imageUrl: imageOf(item.imageUrl), sku: text(item.sku, 60) };
  });
  const supplier = String(body.supplier ?? "");
  const seenTags = new Set<string>();
  const tags = (Array.isArray(body.tags) ? body.tags : []).map((tag) => text(tag, 40))
    .filter((tag) => tag && !seenTags.has(tag.toLocaleLowerCase("pt-BR")) && seenTags.add(tag.toLocaleLowerCase("pt-BR"))).slice(0, 20);
  return {
    name,
    category: text(body.category, 80),
    imageUrl: imageOf(body.imageUrl),
    gallery: [...new Set((Array.isArray(body.gallery) ? body.gallery : []).map(imageOf).filter(Boolean))].slice(0, MAX_GALLERY),
    description: text(body.description, 2000),
    catalogId: text(body.catalogId, 80),
    fareCode: text(body.fareCode, 20),
    supplier: (SUPPLIERS as readonly string[]).includes(supplier) ? (supplier as SupplierId) : "",
    supplierCode: text(body.supplierCode, 40),
    tags,
    variants,
  };
}

/** Cria (id null) ou atualiza. Devolve o produto salvo; null = id que não existe mais. */
export function saveStoreProduct(db: DatabaseSync, id: number | null, input: StoreProductInput, actor: string, now = new Date()): StoreProduct | null {
  ensure(db);
  const values = [input.name, input.category, input.imageUrl, input.description, input.catalogId, JSON.stringify(input.variants), actor, now.toISOString(),
    input.fareCode, input.supplier, input.supplierCode, JSON.stringify(input.tags), JSON.stringify(input.gallery)];
  if (id === null) {
    const result = db.prepare(`INSERT INTO fare_store_products (name, category, image_url, description, catalog_id, variants, updated_by, updated_at, fare_code, supplier, supplier_code, tags, gallery)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(...values);
    return getStoreProduct(db, Number(result.lastInsertRowid));
  }
  const result = db.prepare(`UPDATE fare_store_products SET name = ?, category = ?, image_url = ?, description = ?, catalog_id = ?, variants = ?,
    updated_by = ?, updated_at = ?, fare_code = ?, supplier = ?, supplier_code = ?, tags = ?, gallery = ? WHERE id = ?`).run(...values, id);
  return result.changes ? getStoreProduct(db, id) : null;
}

export function deleteStoreProduct(db: DatabaseSync, id: number) {
  ensure(db);
  return db.prepare("DELETE FROM fare_store_products WHERE id = ?").run(id).changes > 0;
}
