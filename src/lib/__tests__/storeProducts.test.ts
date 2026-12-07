import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { deleteStoreProduct, getStoreProduct, listStoreProducts, parseStoreProduct, saveStoreProduct, storeIdOf, storePublicIdOfSlug, storeSlug } from "@/lib/storeProducts";

const valid = { name: "Garrafa Térmica 500ml", category: "Garrafas e Squeezes", variants: [{ label: "Preto", price: "39,90", cost: "18,5", stock: "12" }] };

describe("produtos da Loja", () => {
  it("ids e slugs: loja-7 ⇄ loja/7; outros ids não são da loja", () => {
    expect(storeIdOf("loja-7")).toBe(7);
    expect(storeIdOf("cf93")).toBeNull();
    expect(storeIdOf("loja-0")).toBeNull();
    expect(storeIdOf("loja-7x")).toBeNull();
    expect(storeSlug("loja-7")).toBe("loja/7");
    expect(storePublicIdOfSlug("loja/7")).toBe("loja-7");
  });

  it("valida o cadastro: preço com vírgula, custo opcional, estoque inteiro, foto só mockup ou https", () => {
    expect(parseStoreProduct({ ...valid, imageUrl: "javascript:alert(1)" })).toEqual({
      name: "Garrafa Térmica 500ml", category: "Garrafas e Squeezes", imageUrl: "", gallery: [], description: "", catalogId: "", fareCode: "", supplier: "", supplierCode: "", tags: [],
      variants: [{ label: "Preto", price: 39.9, cost: 18.5, stock: 12, imageUrl: "", sku: "" }],
    });
    expect(parseStoreProduct({ ...valid, variants: [{ label: "", price: "1.234,50", cost: "", stock: 0, imageUrl: "https://cdn/x.jpg" }] }).variants)
      .toEqual([{ label: "Única", price: 1234.5, cost: 0, stock: 0, imageUrl: "https://cdn/x.jpg", sku: "" }]);
    expect(parseStoreProduct({ ...valid, fareCode: "X13045", supplier: "xbz", supplierCode: "19104", variants: [{ label: "Azul", price: "57,36", sku: "19104-AZU" }] }))
      .toMatchObject({ fareCode: "X13045", supplier: "xbz", supplierCode: "19104", variants: [{ sku: "19104-AZU" }] });
    expect(parseStoreProduct({ ...valid, supplier: "outro" }).supplier).toBe("");
    expect(parseStoreProduct({ ...valid, tags: [" Laser ", "laser", "", "DTF"] }).tags).toEqual(["Laser", "DTF"]);
    expect(() => parseStoreProduct({ ...valid, name: "x" })).toThrow(/nome/);
    expect(() => parseStoreProduct({ ...valid, variants: [] })).toThrow(/cor/);
    expect(() => parseStoreProduct({ ...valid, variants: [{ label: "Preto", price: "", stock: 1 }] })).toThrow(/preço/);
    expect(() => parseStoreProduct({ ...valid, variants: [{ label: "Preto", price: "10", stock: "1,5" }] })).toThrow(/estoque/);
    expect(() => parseStoreProduct({ ...valid, variants: [{ label: "Preto", price: "10" }, { label: "preto", price: "10" }] })).toThrow(/repetida/);
  });

  it("cria, atualiza, lista por nome e exclui", () => {
    const db = new DatabaseSync(":memory:");
    const created = saveStoreProduct(db, null, parseStoreProduct(valid), "Bia", new Date("2026-12-01T12:00:00Z"));
    expect(created).toMatchObject({ id: 1, name: "Garrafa Térmica 500ml", updatedBy: "Bia", fareCode: "", supplier: "" });
    expect(saveStoreProduct(db, 1, parseStoreProduct({ ...valid, fareCode: "X13045", supplier: "xbz", supplierCode: "19104", tags: ["Laser"] }), "Bia"))
      .toMatchObject({ fareCode: "X13045", supplier: "xbz", supplierCode: "19104", tags: ["Laser"] });
    saveStoreProduct(db, null, parseStoreProduct({ ...valid, name: "Caneca Inox" }), "Bia");
    expect(listStoreProducts(db).map((product) => product.name)).toEqual(["Caneca Inox", "Garrafa Térmica 500ml"]);
    expect(saveStoreProduct(db, 1, parseStoreProduct({ ...valid, variants: [{ label: "Preto", price: "45", stock: "3" }] }), "Ana")?.variants[0]).toMatchObject({ price: 45, stock: 3 });
    expect(saveStoreProduct(db, 99, parseStoreProduct(valid), "Ana")).toBeNull();
    expect(deleteStoreProduct(db, 1)).toBe(true);
    expect(getStoreProduct(db, 1)).toBeNull();
  });

  it("fotos extras: só mockup ou https, sem repetir; tabela antiga ganha a coluna", () => {
    expect(parseStoreProduct({ ...valid, gallery: ["https://cdn/a.jpg", "javascript:x", "https://cdn/a.jpg", "https://cdn/b.jpg"] }).gallery)
      .toEqual(["https://cdn/a.jpg", "https://cdn/b.jpg"]);
    const db = new DatabaseSync(":memory:");
    db.exec(`CREATE TABLE fare_store_products (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, category TEXT NOT NULL, image_url TEXT NOT NULL,
      description TEXT NOT NULL, catalog_id TEXT NOT NULL, variants TEXT NOT NULL, updated_by TEXT NOT NULL, updated_at TEXT NOT NULL,
      fare_code TEXT NOT NULL DEFAULT '', supplier TEXT NOT NULL DEFAULT '', supplier_code TEXT NOT NULL DEFAULT '', tags TEXT NOT NULL DEFAULT '[]')`);
    db.prepare("INSERT INTO fare_store_products (name, category, image_url, description, catalog_id, variants, updated_by, updated_at) VALUES ('Antigo', '', '', '', '', '[]', 'x', 'x')").run();
    expect(getStoreProduct(db, 1)?.gallery).toEqual([]);
    expect(saveStoreProduct(db, 1, parseStoreProduct({ ...valid, gallery: ["https://cdn/b.jpg"] }), "Bia")?.gallery).toEqual(["https://cdn/b.jpg"]);
  });
});
