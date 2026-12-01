import { AtendimentoError, answerTransfer, dismissTransferNotice } from "@/lib/atendimento/repository";
import { atendimentoDb, json, readJson, withStaff } from "@/lib/atendimento/server";

export const dynamic = "force-dynamic";

/** Transferência de conversa: quem recebeu aceita ou recusa; quem pediu marca o aviso da resposta como visto ("ok"). */
export const POST = withStaff(async (staff, request, context: RouteContext<"/api/atendimento/transferencias/[id]">) => {
  const { id } = await context.params;
  const db = atendimentoDb();
  const body = await readJson(request);
  if (body.action === "ok") {
    dismissTransferNotice(db, id, staff);
    return json({ ok: true });
  }
  if (body.action !== "aceitar" && body.action !== "recusar") throw new AtendimentoError("INVALID_REQUEST", "Ação desconhecida.");
  return json(answerTransfer(db, id, staff, body.action === "aceitar"));
});
