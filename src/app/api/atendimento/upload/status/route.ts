import { AtendimentoError } from "@/lib/atendimento/repository";
import { json, withStaff } from "@/lib/atendimento/server";
import { postWhatsAppStatus, STATUS_FILE_MAX } from "@/lib/atendimento/whatsapp";

export const dynamic = "force-dynamic";

/**
 * Postar Status no WhatsApp da loja (vai para todos os clientes que já falaram com ela): só administradores.
 * Corpo = foto/vídeo (vazio no Status de texto); dados nos cabeçalhos x-kind, x-text (codificado) e x-color.
 * Fora do proxy do site (arquivos grandes).
 */
export const POST = withStaff(async (staff, request) => {
  if (staff.role !== "admin") return json({ error: "FORBIDDEN", message: "Só administradores postam Status." }, 403);
  const kind = request.headers.get("x-kind");
  let text = "";
  try {
    text = decodeURIComponent(request.headers.get("x-text") ?? "");
  } catch {
    throw new AtendimentoError("INVALID_REQUEST", "Texto inválido.");
  }
  if (kind === "texto") return json(await postWhatsAppStatus({ kind, text, color: request.headers.get("x-color") ?? "" }), 201);
  if (kind !== "imagem" && kind !== "video") throw new AtendimentoError("INVALID_REQUEST", "Status aceita texto, foto ou vídeo.");
  if (Number(request.headers.get("content-length") ?? 0) > STATUS_FILE_MAX) throw new AtendimentoError("INVALID_REQUEST", "Arquivo grande demais (até 64 MB).");
  const file = new Uint8Array(await request.arrayBuffer());
  const mime = (request.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  return json(await postWhatsAppStatus({ kind, mime, text, file }), 201);
});
