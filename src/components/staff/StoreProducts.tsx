"use client";

import { useState } from "react";
import { Plus, Search, Trash2, Upload, X } from "lucide-react";
import { PRODUCT_CATEGORIES } from "@/lib/productCategories";
import { brl, cleanMoney, moneyInput } from "@/components/staff/quoteEditorShared";
import type { StoreProduct, StoreProductInput } from "@/lib/storeProducts";

/**
 * Cadastro da Loja (área da equipe): produtos da prateleira com preço de venda e estoque próprios.
 * Aparecem na aba "Loja" do "Escolha o produto" do orçamento. Estoque é ajustado à mão aqui.
 */

type VariantForm = { key: number; label: string; price: string; cost: string; stock: string; imageUrl: string; sku: string };
/** Códigos (Fare, fornecedor, SKU da cor) vêm do catálogo ao copiar; a tela só mostra e devolve ao salvar. */
type Form = Pick<StoreProductInput, "fareCode" | "supplier" | "supplierCode" | "tags"> & { id: number | null; name: string; category: string; imageUrl: string; gallery: string[]; description: string; catalogId: string; variants: VariantForm[] };

let nextKey = 1;
const emptyVariant = (): VariantForm => ({ key: nextKey++, label: "Única", price: "", cost: "", stock: "0", imageUrl: "", sku: "" });
const EMPTY: Form = { id: null, name: "", category: "", imageUrl: "", gallery: [], description: "", catalogId: "", fareCode: "", supplier: "", supplierCode: "", tags: [], variants: [] };
const MAX_GALLERY = 12;
const SUPPLIER_NAMES: Record<string, string> = { xbz: "XBZ", spot: "Spot", asia: "Asia Import" };
/** "X13045 · XBZ 19104"; vazio = cadastrado do zero. */
const codesLabel = (product: Pick<StoreProductInput, "fareCode" | "supplier" | "supplierCode">) =>
  [product.fareCode, product.supplier ? `${SUPPLIER_NAMES[product.supplier]} ${product.supplierCode}` : ""].filter(Boolean).join(" · ");

function toForm(product: StoreProductInput & { id?: number }): Form {
  return {
    id: product.id ?? null,
    name: product.name,
    category: product.category,
    imageUrl: product.imageUrl,
    gallery: product.gallery,
    description: product.description,
    catalogId: product.catalogId,
    fareCode: product.fareCode,
    supplier: product.supplier,
    supplierCode: product.supplierCode,
    tags: product.tags, // internas: não aparecem, só voltam ao salvar
    variants: product.variants.map((variant) => ({
      key: nextKey++, label: variant.label, price: moneyInput(variant.price), cost: variant.cost ? moneyInput(variant.cost) : "", stock: String(variant.stock), imageUrl: variant.imageUrl, sku: variant.sku,
    })),
  };
}

const plain = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const units = (value: number) => value.toLocaleString("pt-BR");

function priceRange(product: StoreProduct) {
  const prices = product.variants.map((variant) => variant.price);
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  return min === max ? brl(min) : `${brl(min)} a ${brl(max)}`;
}

async function post(body: unknown) {
  const response = await fetch("/api/backoffice/loja", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = (await response.json().catch(() => ({}))) as { product?: StoreProduct; message?: string };
  if (!response.ok) throw new Error(data.message ?? "Não foi possível salvar.");
  return data;
}

/** Busca da Loja: nome, categoria e códigos (sistema/Fare, fornecedor e código de barras/SKU de cada cor). */
const searchText = (product: StoreProduct) =>
  `${product.name} ${product.category} ${product.fareCode} ${product.supplierCode} ${product.variants.map((variant) => variant.sku).join(" ")}`;

export function StoreProducts({ initial }: { initial: StoreProduct[] }) {
  const [products, setProducts] = useState(initial);
  const [query, setQuery] = useState("");
  const [form, setForm] = useState<Form | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const words = plain(query).split(/\s+/).filter(Boolean);
  const shown = products.filter((product) => words.every((word) => plain(searchText(product)).includes(word)));

  function open(next: Form) {
    setForm(next);
    setError(null);
    setNotice(null);
    setConfirmDelete(false);
  }
  const change = (patch: Partial<Form>) => setForm((current) => (current ? { ...current, ...patch } : current));
  const changeVariant = (key: number, patch: Partial<VariantForm>) => setForm((current) => (current ? { ...current, variants: current.variants.map((variant) => (variant.key === key ? { ...variant, ...patch } : variant)) } : current));

  async function copyFromCatalog() {
    const code = query.trim();
    if (!code) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/backoffice/loja?copiar=${encodeURIComponent(code)}`, { cache: "no-store" });
      const data = (await response.json().catch(() => ({}))) as { product?: StoreProductInput; message?: string };
      if (!response.ok || !data.product) throw new Error(data.message ?? "Produto não encontrado no catálogo.");
      open(toForm(data.product));
      setNotice("Copiado do catálogo: preço sugerido = custo × 2 e estoque 0. Confira antes de salvar.");
      setQuery("");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Erro inesperado.");
    } finally {
      setBusy(false);
    }
  }

  /** extra: vai para as fotos extras (galeria); senão troca a foto principal. */
  async function uploadPhoto(file: File, extra = false) {
    setBusy(true);
    setError(null);
    const body = new FormData();
    body.set("file", file);
    try {
      const response = await fetch("/api/backoffice/mockups", { method: "POST", body });
      const data = (await response.json().catch(() => ({}))) as { mockupUrl?: string; message?: string };
      if (!response.ok || !data.mockupUrl) throw new Error(data.message ?? "Não foi possível enviar a foto.");
      const url = data.mockupUrl;
      if (extra) setForm((current) => (current && !current.gallery.includes(url) ? { ...current, gallery: [...current.gallery, url] } : current));
      else change({ imageUrl: url });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Erro inesperado.");
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    if (!form) return;
    setBusy(true);
    setError(null);
    try {
      const { product } = await post({ action: "salvar", ...form, variants: form.variants.map(({ label, price, cost, stock, imageUrl, sku }) => ({ label, price, cost, stock, imageUrl, sku })) });
      if (!product) throw new Error("Não foi possível salvar.");
      setProducts((list) => [...list.filter((entry) => entry.id !== product.id), product].sort((a, b) => a.name.localeCompare(b.name, "pt-BR", { sensitivity: "base" })));
      setForm(null);
      setNotice(`"${product.name}" salvo.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Erro inesperado.");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!form?.id) return;
    if (!confirmDelete) return setConfirmDelete(true);
    setBusy(true);
    try {
      await post({ action: "excluir", id: form.id });
      setProducts((list) => list.filter((entry) => entry.id !== form.id));
      setNotice(`"${form.name}" excluído.`);
      setForm(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Erro inesperado.");
    } finally {
      setBusy(false);
    }
  }

  if (form) {
    const categories = form.category && !(PRODUCT_CATEGORIES as readonly string[]).includes(form.category) ? [form.category, ...PRODUCT_CATEGORIES] : PRODUCT_CATEGORIES;
    return (
      <section className="qe-card sp-form" aria-labelledby="sp-form-title">
        <h2 id="sp-form-title">{form.id ? "Editar produto da loja" : "Novo produto da loja"}</h2>
        {notice ? <p className="qe-hint">{notice}</p> : null}
        <p className="qe-hint">{codesLabel(form) ? `Códigos: ${codesLabel(form)} (do catálogo)` : "Sem código: cadastrado do zero."}</p>
        <div className="sp-form-top">
          <div className="sp-photo">
            <span className="qe-thumb">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {form.imageUrl ? <img alt="" src={form.imageUrl} /> : <small className="qe-muted">Sem foto</small>}
            </span>
            <label className="qe-btn qe-btn-secondary sp-upload">
              <Upload aria-hidden="true" size={15} /> Enviar foto
              <input accept="image/*" className="sp-file" disabled={busy} onChange={(event) => { const file = event.target.files?.[0]; if (file) void uploadPhoto(file); event.target.value = ""; }} type="file" />
            </label>
            {form.imageUrl ? <button className="qe-btn-text" onClick={() => change({ imageUrl: "" })} type="button">Remover foto</button> : null}
          </div>
          <div className="sp-fields">
            <label className="qe-field">
              <span>Nome</span>
              <input maxLength={120} onChange={(event) => change({ name: event.target.value })} value={form.name} />
            </label>
            <label className="qe-field">
              <span>Categoria</span>
              <select onChange={(event) => change({ category: event.target.value })} value={form.category}>
                <option value="">Sem categoria</option>
                {categories.map((name) => <option key={name} value={name}>{name}</option>)}
              </select>
            </label>
            <label className="qe-field sp-span-2">
              <span>Descrição (opcional)</span>
              <textarea maxLength={2000} onChange={(event) => change({ description: event.target.value })} value={form.description} />
            </label>
          </div>
        </div>

        <h3 className="sp-sub">Fotos extras</h3>
        <ul className="sp-gallery" aria-label="Fotos extras do produto">
          {form.gallery.map((url, index) => (
            <li key={url}>
              <span className="qe-thumb">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img alt={`Foto extra ${index + 1}`} src={url} />
              </span>
              <button aria-label={`Remover foto extra ${index + 1}`} className="sp-gallery-rm" onClick={() => change({ gallery: form.gallery.filter((entry) => entry !== url) })} type="button"><X size={14} /></button>
            </li>
          ))}
          {form.gallery.length < MAX_GALLERY ? (
            <li>
              <label className="qe-btn qe-btn-secondary sp-upload">
                <Plus aria-hidden="true" size={15} /> Adicionar foto
                <input accept="image/*" className="sp-file" disabled={busy} onChange={(event) => { const file = event.target.files?.[0]; if (file) void uploadPhoto(file, true); event.target.value = ""; }} type="file" />
              </label>
            </li>
          ) : null}
        </ul>

        <h3 className="sp-sub">Cores, preço e estoque</h3>
        <div className="sp-variants" role="table" aria-label="Cores do produto">
          <div className="sp-vrow sp-vhead" role="row">
            <span role="columnheader">Cor</span><span role="columnheader">Preço de venda (R$)</span><span role="columnheader">Custo (R$, opcional)</span><span role="columnheader">Estoque</span><span />
          </div>
          {form.variants.map((variant, index) => (
            <div className="sp-vrow" key={variant.key} role="row">
              <input aria-label={`Cor ${index + 1}`} maxLength={60} title={variant.sku ? `Código da cor no fornecedor: ${variant.sku}` : undefined} onChange={(event) => changeVariant(variant.key, { label: event.target.value })} value={variant.label} />
              <input aria-label={`Preço de venda da cor ${index + 1}`} inputMode="decimal" onChange={(event) => changeVariant(variant.key, { price: cleanMoney(event.target.value) })} placeholder="0,00" value={variant.price} />
              <input aria-label={`Custo da cor ${index + 1}`} inputMode="decimal" onChange={(event) => changeVariant(variant.key, { cost: cleanMoney(event.target.value) })} placeholder="—" value={variant.cost} />
              <input aria-label={`Estoque da cor ${index + 1}`} inputMode="numeric" onChange={(event) => changeVariant(variant.key, { stock: event.target.value.replace(/\D/g, "").slice(0, 8) })} value={variant.stock} />
              <button aria-label={`Remover cor ${variant.label || index + 1}`} className="qe-rm" onClick={() => change({ variants: form.variants.filter((entry) => entry.key !== variant.key) })} type="button"><Trash2 size={15} /></button>
            </div>
          ))}
        </div>
        <button className="qe-btn-text sp-addcolor" onClick={() => change({ variants: [...form.variants, { ...emptyVariant(), label: form.variants.length ? "" : "Única" }] })} type="button"><Plus size={14} /> Adicionar cor</button>

        {error ? <p className="qe-error" role="alert">{error}</p> : null}
        <div className="sp-actions">
          {form.id ? (
            <button className="qe-btn qe-btn-secondary sp-delete" disabled={busy} onClick={() => void remove()} type="button">{confirmDelete ? "Confirmar exclusão" : "Excluir"}</button>
          ) : null}
          <span className="sp-grow" />
          <button className="qe-btn qe-btn-secondary" disabled={busy} onClick={() => setForm(null)} type="button">Cancelar</button>
          <button className="qe-btn qe-btn-primary" disabled={busy} onClick={() => void save()} type="button">{busy ? "Salvando…" : "Salvar"}</button>
        </div>
      </section>
    );
  }

  return (
    <>
      <section className="qe-card">
        <div className="sp-toolbar">
          <div className="qe-search sp-search">
            <Search aria-hidden="true" size={16} />
            <input aria-label="Buscar produto da loja por nome ou código" onChange={(event) => setQuery(event.target.value)} placeholder="Buscar por nome ou código..." value={query} />
          </div>
          <button className="qe-btn qe-btn-secondary" disabled={busy || !query.trim()} onClick={() => void copyFromCatalog()} title="Copia do catálogo (XBZ, Spot, Asia) o produto com o código digitado na busca" type="button">Copiar do catálogo</button>
          <button className="qe-btn qe-btn-primary" onClick={() => open({ ...EMPTY, variants: [emptyVariant()] })} type="button"><Plus size={15} /> Novo produto</button>
        </div>
        {notice ? <p className="qe-hint">{notice}</p> : null}
        {error ? <p className="qe-error" role="alert">{error}</p> : null}
      </section>

      <section className="qe-card">
        <h2>{units(shown.length)} {shown.length === 1 ? "produto" : "produtos"}</h2>
        {products.length && !shown.length ? <p className="qe-hint">Nenhum produto da loja com essa busca.</p> : null}
        {!products.length ? <p className="qe-hint">Nenhum produto cadastrado. Use &quot;Copiar do catálogo&quot; (XBZ, Spot, Asia) ou &quot;Novo produto&quot;.</p> : null}
        <ul className="sp-list">
          {shown.map((product) => {
            const stock = product.variants.reduce((sum, variant) => sum + variant.stock, 0);
            return (
              <li key={product.id}>
                <button className="sp-item" onClick={() => open(toForm(product))} type="button">
                  <span className="qe-thumb qe-thumb-sm">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {product.imageUrl ? <img alt="" loading="lazy" src={product.imageUrl} /> : null}
                  </span>
                  <span className="sp-name"><b>{product.name}</b><small>{[codesLabel(product), product.category || "Sem categoria", product.variants.map((variant) => variant.label).join(", ")].filter(Boolean).join(" · ")}</small></span>
                  <span className="sp-num">{priceRange(product)}</span>
                  <span className={stock ? "sp-num" : "sp-num sp-zero"}>{units(stock)} un.</span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>
    </>
  );
}
