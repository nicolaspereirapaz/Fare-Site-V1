// Cadastra na Loja produtos do catálogo a partir de uma lista de compras (CSV "codigo;produto;cor;arquivo;url_foto;...").
// Uso: node ... scripts/loja-importar.mts <lista.csv> <código,código,...> [--gravar]
// Sem --gravar só mostra o que faria. Cores = TODAS as da lista daquele código (casadas pelo código composto do
// catálogo, mesmo sem estoque no fornecedor). Cor que saiu do catálogo entra com o nome e a foto da lista e o custo
// das outras cores. Preço = custo × 2, estoque 0. Códigos = os do produto de origem (Fare, fornecedor e SKU da cor).
// Produto já cadastrado (mesmo nome): só completa os códigos; nome, cores, preço e estoque ficam como estão.
import { readFileSync } from "node:fs";
import { database } from "../src/lib/auth";
import { familyKey, supplierCodeOf, supplierOf } from "../src/lib/productCodes";
import { publicProductId, toPublicCatalogProduct } from "../src/lib/publicCatalog";
import { listStoreProducts, parseStoreProduct, saveStoreProduct } from "../src/lib/storeProducts";
import { formatProductName } from "../src/lib/text/names";
import { groupAvailableProducts, inferCategory } from "../src/lib/xbz";
import { getLocalCatalog } from "../src/lib/xbzCatalogService";

const [file, codesArg, flag] = process.argv.slice(2);
if (!file || !codesArg) {
  console.error("Uso: loja-importar.mts <lista.csv> <código,código,...> [--gravar]");
  process.exit(1);
}
const save = flag === "--gravar";
const norm = (value: string) => value.trim().toUpperCase().replace(/\s+/g, "");
const rows = readFileSync(file, "utf8").replace(/^﻿/, "").split(/\r?\n/).slice(1).filter(Boolean)
  .map((line) => { const [codigo, produto, cor, , foto] = line.split(";"); return { codigo: norm(codigo), produto, cor: cor.trim(), foto: (foto ?? "").trim() }; });
const familyOf = (codigo: string) => codigo.split("-")[0];
// "09284" na conversa = "E@09284" na lista.
const sameCode = (family: string, code: string) => family === code || family.replace(/^E@/, "") === code.replace(/^E@/, "");

const ABBREVIATIONS: Record<string, string> = { CIN: "Cinza", LIL: "Lilás", MAR: "Marrom", ROS: "Rosa", PRE: "Preto", BCO: "Branco", AZU: "Azul", VD: "Verde" };
const titleColor = (cor: string) => ABBREVIATIONS[cor.toUpperCase()]
  ?? cor.split("/").map((part) => part.trim().toLowerCase().replace(/(^|\s)\p{L}/gu, (letter) => letter.toUpperCase())).join(" / ");

const { products, fareCodes } = await getLocalCatalog();
const byCompound = new Map(products.map((product) => [norm(product.compoundCode || product.sku), product]));
const grouped = groupAvailableProducts(products);
const existing = new Map(listStoreProducts(database).map((product) => [product.name.toLowerCase(), product]));
let failed = 0;

for (const code of codesArg.split(/[\s,]+/).filter(Boolean).map(norm)) {
  const wanted = rows.filter((row) => sameCode(familyOf(row.codigo), code));
  if (!wanted.length) {
    console.log(`✗ ${code}: não está na lista`);
    failed++;
    continue;
  }
  const raws = wanted.map((row) => byCompound.get(row.codigo) ?? null);
  const found = raws.filter((raw): raw is NonNullable<typeof raw> => raw !== null);
  const first = found[0];
  const codes = {
    fareCode: first ? fareCodes.get(familyKey(first)) ?? "" : "",
    supplier: first ? supplierOf(first) : "",
    supplierCode: found.length ? supplierCodeOf(found) : familyOf(wanted[0].codigo),
  };
  // Produto à venda no catálogo (cores com estoque): dá nome da cor, categoria e o id público.
  const group = first ? grouped.find((entry) => entry.variants.some((variant) => variant.familyCode === first.familyCode)) : undefined;
  const labels = new Map(group ? toPublicCatalogProduct(group).variants.map((variant, index) => [norm(group.variants[index].compoundCode || group.variants[index].sku), variant.label.replace(/ \(tom \d+\)$/, "")]) : []); // "(tom 2)" só desempata cores no catálogo
  const knownCost = Math.max(0, ...raws.map((raw) => raw?.price ?? 0));
  const name = formatProductName(group?.name ?? first?.name ?? wanted[0].produto);
  const variants = wanted.map((row, index) => {
    const raw = raws[index];
    const cost = raw?.price && raw.price > 0 ? raw.price : knownCost;
    const image = raw?.imageUrl || (row.foto.startsWith("https://") ? row.foto : "");
    return { label: labels.get(row.codigo) ?? titleColor(row.cor), cost, price: Math.round(cost * 200) / 100, stock: 0, imageUrl: image, sku: row.codigo, from: raw ? "catálogo" : "LISTA (saiu do catálogo)" };
  });
  const stored = existing.get(name.toLowerCase());
  console.log(`${stored ? "=" : "✓"} ${code} ${name} — ${codes.fareCode || "sem código Fare"} · ${codes.supplier.toUpperCase()} ${codes.supplierCode}${stored ? ` (JÁ CADASTRADO loja-${stored.id}: só códigos)` : ""}`);
  for (const [index, variant] of variants.entries()) console.log(`    ${wanted[index].codigo.padEnd(14)} ${variant.label.padEnd(20)} custo ${variant.cost.toFixed(2).padStart(6)} → preço ${variant.price.toFixed(2).padStart(6)}  ${variant.imageUrl ? "foto" : "SEM FOTO"}  ${variant.from}`);
  if (!knownCost) { console.log("    ✗ sem custo no catálogo: cadastre à mão"); failed++; continue; }
  if (!save) continue;
  if (stored) {
    const skuOf = new Map(variants.map((variant) => [variant.label, variant.sku]));
    saveStoreProduct(database, stored.id, parseStoreProduct({
      ...stored, ...codes, variants: stored.variants.map((variant) => ({ ...variant, sku: variant.sku || skuOf.get(variant.label) || "" })),
    }), "Importação lista XBZ");
    console.log(`    códigos gravados em loja-${stored.id}`);
    continue;
  }
  const input = parseStoreProduct({
    ...codes,
    name,
    category: group?.category ?? inferCategory(name, "", ""),
    imageUrl: group?.imageUrl || variants.find((variant) => variant.imageUrl)?.imageUrl || "",
    description: group?.description ?? "",
    catalogId: group ? publicProductId(group.internalCode) : "",
    variants,
  });
  const saved = saveStoreProduct(database, null, input, "Importação lista XBZ");
  if (saved) existing.set(name.toLowerCase(), saved);
  console.log(`    gravado: loja-${saved?.id}`);
}
console.log(save ? "Gravado." : "Só conferência (use --gravar para cadastrar).");
process.exit(failed ? 2 : 0);
