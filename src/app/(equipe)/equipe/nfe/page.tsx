import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { NfeEmissor } from "@/components/staff/NfeEmissor";
import { StaffTopbar } from "@/components/staff/StaffTopbar";
import { ambienteNfe } from "@/lib/nfe/sefaz";
import { getStaffSession } from "@/lib/staff/server";
import "@/components/staff/quoteEditor.css";
import "@/components/staff/nfse.css";

export const metadata: Metadata = { title: "Emissor de NF-e e NFC-e" };
export const dynamic = "force-dynamic";

export default async function NfePage() {
  const session = await getStaffSession();
  if (!session) redirect("/equipe/entrar");
  const amb = ambienteNfe();
  return (
    <>
      <StaffTopbar current="nfe" name={session.user.name} role={session.user.role} />
      <main className="qe-page">
        <h1 className="qe-title">Emissor de NF-e e NFC-e</h1>
        <p className="nf-ambiente" data-amb={amb}>{amb === 1 ? "Produção: notas fiscais de verdade" : "Ambiente de teste: notas sem valor fiscal"}</p>
        <NfeEmissor ambiente={amb} />
      </main>
    </>
  );
}
