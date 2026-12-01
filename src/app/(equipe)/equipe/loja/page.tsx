import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { StaffTopbar } from "@/components/staff/StaffTopbar";
import { StoreProducts } from "@/components/staff/StoreProducts";
import { database } from "@/lib/auth";
import { hasBackofficeAccess, resolveUserRole } from "@/lib/backoffice/access";
import { getStaffSession } from "@/lib/staff/server";
import { listStoreProducts } from "@/lib/storeProducts";
import "@/components/staff/quoteEditor.css";
import "@/components/staff/storeProducts.css";

export const metadata: Metadata = { title: "Loja" };
export const dynamic = "force-dynamic";

/** Produtos da Loja (pronta-entrega): preço de venda e estoque próprios; aparecem na aba "Loja" do orçamento. */
export default async function StoreProductsPage() {
  const session = await getStaffSession();
  if (!session) redirect("/equipe/entrar");
  if (!hasBackofficeAccess(resolveUserRole(session.user))) redirect("/equipe");
  return (
    <>
      <StaffTopbar current="loja" name={session.user.name} role={session.user.role} />
      <main className="qe-page">
        <h1 className="qe-title">Loja</h1>
        <StoreProducts initial={listStoreProducts(database)} />
      </main>
    </>
  );
}
