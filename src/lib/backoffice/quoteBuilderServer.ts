import { database } from "@/lib/auth";
import type { BuilderProduct } from "@/lib/backoffice/quoteBuilder";
import { createQuoteBuilderHandlers, type QuoteBuilderDeps } from "@/lib/backoffice/quoteBuilderHandlers";
import { createDirectOrderHandler } from "@/lib/backoffice/directOrderHandlers";
import { browseStaffCatalog, parseStaffFilters, type StaffFilters } from "@/lib/backoffice/productSearch";
import { formatProductName } from "@/lib/text/names";
import { isProfileComplete } from "@/lib/account/profile";
import { getCustomerProfile } from "@/lib/account/profileRepository";
import { queryCatalog } from "@/lib/catalogQuery";
import { familyKey, supplierCodeOf, supplierOf } from "@/lib/productCodes";
import { publicProductId, toPublicCatalogProduct } from "@/lib/publicCatalog";
import { readSpotCustomizations, refreshSpotCustomizationsInBackground } from "@/lib/suppliers/spotCustomizations";
import { readStaffSession } from "@/lib/staff/server";
import { getStoreProduct, listStoreProducts, storeIdOf, storePublicId, type StoreProduct, type StoreProductInput } from "@/lib/storeProducts";
import { groupAvailableProducts, type CatalogProduct } from "@/lib/xbz";
import { getCatalogDatabase } from "@/lib/xbzCatalogRepository";
import { getLocalCatalog } from "@/lib/xbzCatalogService";

function toBuilderProduct(product: CatalogProduct, fareCodes: Map<string, string>): BuilderProduct {
  const first = product.variants[0];
  const supplier = supplierOf(first);
  const labels = toPublicCatalogProduct(product).variants.map((variant) => variant.label);
  let spotOptions: BuilderProduct["spotOptions"] = [];
  if (supplier === "spot") {
    const catalog = getCatalogDatabase();
    refreshSpotCustomizationsInBackground(catalog);
    spotOptions = readSpotCustomizations(catalog, first.familyCode.replace(/^spot:/, ""));
  }
  return {
    publicId: publicProductId(product.internalCode),
    name: product.name,
    category: product.category,
    imageUrl: product.imageUrl,
    description: product.description,
    fareCode: fareCodes.get(familyKey(first)) ?? "",
    supplier,
    supplierCode: supplierCodeOf(product.variants),
    variants: product.variants
      .map((variant, index) => ({
        label: labels[index],
        cost: variant.price ?? 0,
        stock: variant.stockAvailable,
        sku: variant.supplier ? variant.sku : variant.compoundCode || variant.sku,
        imageUrl: variant.imageUrl || product.imageUrl,
      }))
      .filter((variant) => variant.cost > 0),
    spotOptions,
  };
}

/** Produto da Loja no formato do editor: preço de venda fixo por cor, estoque da loja; códigos do produto de origem. */
function storeBuilderProduct(product: StoreProduct): BuilderProduct {
  return {
    publicId: storePublicId(product.id),
    name: product.name,
    category: product.category,
    imageUrl: product.imageUrl,
    ...(product.gallery.length ? { gallery: product.gallery } : {}),
    description: product.description,
    fareCode: product.fareCode,
    supplier: "loja",
    ...(product.supplier ? { sourceSupplier: product.supplier } : {}),
    supplierCode: product.supplierCode,
    variants: product.variants.map((variant) => ({ label: variant.label, cost: variant.cost, price: variant.price, stock: variant.stock, sku: variant.sku, imageUrl: variant.imageUrl || product.imageUrl })),
    spotOptions: [],
  };
}

const plain = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Aba Loja: busca pelo nome, categoria e códigos (Fare/sistema, fornecedor e código de barras/SKU da cor); filtros e ordem da equipe valem sobre o PREÇO de venda (no lugar do custo). */
function browseStore(filters: StaffFilters) {
  const words = plain(filters.query).split(/\s+/).filter(Boolean);
  const entries = listStoreProducts(database)
    .filter((product) => words.every((word) => plain(`${product.name} ${product.category} ${product.fareCode} ${product.supplierCode} ${product.variants.map((variant) => variant.sku).join(" ")}`).includes(word)))
    .map((product) => ({
      ref: product,
      name: product.name,
      supplier: "loja" as const,
      category: product.category,
      variants: product.variants.map((variant) => ({ label: variant.label, cost: variant.price, stock: variant.stock })),
    }));
  const result = browseStaffCatalog(entries, filters);
  return { ...result, items: result.items.map(({ ref, match }) => ({ product: storeBuilderProduct(ref), match })) };
}

async function catalog() {
  const { products, fareCodes } = await getLocalCatalog();
  const grouped = groupAvailableProducts(products);
  const byId = new Map(grouped.map((product) => [publicProductId(product.internalCode), product]));
  // Na equipe a busca também acha pelo código do fornecedor (o site não).
  const codeOf = (product: CatalogProduct) => `${fareCodes.get(familyKey(product.variants[0])) ?? ""} ${supplierCodeOf(product.variants)}`;
  return {
    lookup: (publicId: string) => {
      const storeId = storeIdOf(publicId);
      if (storeId !== null) {
        const stored = getStoreProduct(database, storeId);
        return stored ? storeBuilderProduct(stored) : null;
      }
      const product = byId.get(publicId);
      return product ? toBuilderProduct(product, fareCodes) : null;
    },
    browse: (filters: StaffFilters) => {
      const words = filters.query.toLowerCase().split(/\s+/).filter(Boolean);
      const exact = words.length ? grouped.filter((product) => codeOf(product).toLowerCase().split(/\s+/).some((code) => words.includes(code))) : [];
      // Ordem de relevância (busca) ou destaque por categoria (sem busca); filtros e ordem da equipe vêm depois.
      const ranked = exact.length ? exact : queryCatalog(grouped, { query: filters.query, category: "", quantity: null, minPrice: null, maxPrice: null, sort: "relevancia", pricesVisible: true }, codeOf);
      const entries = ranked.map((product) => {
        const labels = toPublicCatalogProduct(product).variants.map((variant) => variant.label);
        return {
          ref: product,
          name: product.name,
          supplier: supplierOf(product.variants[0]),
          category: product.category,
          variants: product.variants.map((variant, index) => ({ label: labels[index], cost: variant.price ?? 0, stock: variant.stockAvailable })),
        };
      });
      const result = browseStaffCatalog(entries, filters);
      return { ...result, items: result.items.map(({ ref, match }) => ({ product: toBuilderProduct(ref, fareCodes), match })) };
    },
    browseStore,
  };
}

/**
 * Cadastro da Loja a partir do catálogo: código Fare ("X10304") ou do fornecedor ("00518").
 * Nome, foto, descrição e cores vêm do catálogo; custo = o do fornecedor; preço sugerido = custo × 2
 * (regra dos Brindes sem o frete do fornecedor); estoque 0 (a equipe conta e ajusta).
 */
export async function storeDraftFromCatalog(code: string): Promise<StoreProductInput | null> {
  const wanted = code.trim().toLowerCase();
  if (!wanted) return null;
  const { browse } = await catalog();
  const found = browse(parseStaffFilters(new URLSearchParams({ q: wanted, porPagina: "60" }))).items
    .map(({ product }) => product)
    .find((product) => product.fareCode.toLowerCase() === wanted || product.supplierCode.toLowerCase() === wanted);
  if (!found) return null;
  return {
    name: formatProductName(found.name),
    category: found.category,
    imageUrl: found.imageUrl,
    gallery: [],
    description: found.description ?? "",
    catalogId: found.publicId,
    fareCode: found.fareCode,
    supplier: found.supplier === "loja" ? "" : found.supplier,
    supplierCode: found.supplierCode,
    tags: [],
    variants: found.variants.map((variant) => ({ label: variant.label, price: Math.round(variant.cost * 200) / 100, cost: variant.cost, stock: 0, imageUrl: variant.imageUrl, sku: variant.sku })),
  };
}

const builderDeps: QuoteBuilderDeps = {
  getSession: readStaffSession as never,
  database: () => database,
  catalog,
  readBilling: (userId) => {
    const profile = getCustomerProfile(database, userId);
    if (!isProfileComplete({ ...profile, name: "cliente" })) return null;
    const { personType, document, companyName, tradeName, stateRegistration, address } = profile;
    return { personType, document, companyName, tradeName, stateRegistration, address };
  },
};

export const quoteBuilderHandlers = createQuoteBuilderHandlers(builderDeps);
export const createStaffOrder = createDirectOrderHandler(builderDeps);
