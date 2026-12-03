import { notaPorChave } from "@/lib/nfe/db";
import { lerDanfe } from "@/lib/nfe/danfe";
import { gerarDanfe } from "@/lib/nfe/danfe-pdf";
import { exigirEquipe } from "@/lib/nfse/rotas";

export const dynamic = "force-dynamic";

/** DANFE (NF-e) ou DANFCE (NFC-e) da nota autorizada. */
export async function GET(request: Request, context: RouteContext<"/api/equipe/nfe/[chave]/pdf">) {
  const acesso = await exigirEquipe(request);
  if ("erro" in acesso) return acesso.erro;
  const { chave } = await context.params;
  const nota = /^\d{44}$/.test(chave) ? notaPorChave(chave) : undefined;
  if (!nota?.xml || (nota.status !== "autorizada" && nota.status !== "cancelada")) return new Response("Nota não encontrada.", { status: 404 });
  const pdf = await gerarDanfe(lerDanfe(nota.xml), { cancelada: nota.status === "cancelada" });
  return new Response(new Uint8Array(pdf), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${nota.modelo === 65 ? "NFCe" : "NFe"}-${chave}.pdf"`, "Cache-Control": "no-store" },
  });
}
