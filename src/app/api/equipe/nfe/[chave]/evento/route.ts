import { cancelar, cartaCorrecao, conferir } from "@/lib/nfe/emitir";
import { exigirEquipe, json } from "@/lib/nfse/rotas";

export const dynamic = "force-dynamic";

/** { tipo: "cancelar", texto } | { tipo: "cce", texto } | { tipo: "conferir" } */
export async function POST(request: Request, context: RouteContext<"/api/equipe/nfe/[chave]/evento">) {
  const acesso = await exigirEquipe(request);
  if ("erro" in acesso) return acesso.erro;
  const { chave } = await context.params;
  if (!/^\d{44}$/.test(chave)) return json({ ok: false, erros: ["Chave inválida."] }, 400);
  const corpo = (await request.json().catch(() => ({}))) as { tipo?: string; texto?: string };
  const r =
    corpo.tipo === "cancelar" ? await cancelar(chave, corpo.texto ?? "")
    : corpo.tipo === "cce" ? await cartaCorrecao(chave, corpo.texto ?? "")
    : corpo.tipo === "conferir" ? await conferir(chave)
    : { ok: false as const, erros: ["Ação inválida."] };
  return json(r, r.ok ? 200 : 422);
}
