import { database } from "@/lib/auth";
import { hasBackofficeAccess, resolveUserRole } from "@/lib/backoffice/access";
import { financialMutationGuard } from "@/lib/backoffice/financialMutationGuard";
import { storeDraftFromCatalog } from "@/lib/backoffice/quoteBuilderServer";
import { getStaffSession } from "@/lib/staff/server";
import { deleteStoreProduct, listStoreProducts, parseStoreProduct, saveStoreProduct } from "@/lib/storeProducts";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

async function staff(request: Request) {
  const session = await getStaffSession(request.headers);
  if (!session) return { error: json({ error: "AUTH_REQUIRED", message: "Entre na área da equipe." }, 401) };
  if (!hasBackofficeAccess(resolveUserRole(session.user))) return { error: json({ error: "FORBIDDEN" }, 403) };
  return { session };
}

/**
 * Produtos da Loja (só equipe).
 *   GET                 → { products }
 *   GET ?copiar=X10304  → { product } montado do catálogo (código Fare ou do fornecedor), para revisar e salvar
 */
export async function GET(request: Request) {
  const access = await staff(request);
  if (access.error) return access.error;
  const code = new URL(request.url).searchParams.get("copiar");
  if (code === null) return json({ products: listStoreProducts(database) });
  const product = await storeDraftFromCatalog(code.slice(0, 40));
  return product ? json({ product }) : json({ error: "NOT_FOUND", message: "Nenhum produto do catálogo com esse código." }, 404);
}

/**
 *   { action: "salvar", id?, name, category, imageUrl, description, catalogId, variants: [{ label, price, cost, stock, imageUrl }] }
 *   { action: "excluir", id }
 */
export async function POST(request: Request) {
  const access = await staff(request);
  if (access.error) return access.error;
  const rejected = financialMutationGuard(request);
  if (rejected) return rejected;
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return json({ error: "INVALID_REQUEST" }, 400);
  }
  const id = body.id === undefined || body.id === null ? null : Number(body.id);
  if (id !== null && !(Number.isInteger(id) && id > 0)) return json({ error: "INVALID_REQUEST", message: "Produto inválido." }, 400);
  if (body.action === "excluir") {
    if (id === null) return json({ error: "INVALID_REQUEST" }, 400);
    return deleteStoreProduct(database, id) ? json({ ok: true }) : json({ error: "NOT_FOUND", message: "Produto não encontrado." }, 404);
  }
  if (body.action !== "salvar") return json({ error: "INVALID_REQUEST" }, 400);
  try {
    const product = saveStoreProduct(database, id, parseStoreProduct(body), access.session.user.name);
    return product ? json({ product }, id === null ? 201 : 200) : json({ error: "NOT_FOUND", message: "Produto não encontrado (foi excluído?)." }, 404);
  } catch (error) {
    return json({ error: "INVALID_REQUEST", message: error instanceof Error ? error.message : "Dados inválidos." }, 400);
  }
}
