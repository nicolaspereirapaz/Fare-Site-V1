import { notaPorChave } from "@/lib/nfe/db";
import { exigirEquipe } from "@/lib/nfse/rotas";

export const dynamic = "force-dynamic";

/** XML para o cliente ou o contador: a nota (nfeProc), ou ?evento=cancelamento|cce. */
export async function GET(request: Request, context: RouteContext<"/api/equipe/nfe/[chave]/xml">) {
  const acesso = await exigirEquipe(request);
  if ("erro" in acesso) return acesso.erro;
  const { chave } = await context.params;
  const evento = new URL(request.url).searchParams.get("evento");
  const nota = /^\d{44}$/.test(chave) ? notaPorChave(chave) : undefined;
  const xml = evento === "cancelamento" ? nota?.xml_cancelamento : evento === "cce" ? nota?.xml_cce : nota?.status === "autorizada" || nota?.status === "cancelada" ? nota.xml : null;
  if (!xml) return new Response("XML não encontrado.", { status: 404 });
  const nome = `${evento ? `${evento}-` : ""}${chave}.xml`;
  return new Response(xml, { headers: { "Content-Type": "application/xml; charset=utf-8", "Content-Disposition": `attachment; filename="${nome}"`, "Cache-Control": "no-store" } });
}
