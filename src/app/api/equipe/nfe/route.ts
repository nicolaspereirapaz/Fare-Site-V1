import { ultimasNotas } from "@/lib/nfe/db";
import { emitir, type Pedido } from "@/lib/nfe/emitir";
import { ambienteNfe } from "@/lib/nfe/sefaz";
import { exigirEquipe, json } from "@/lib/nfse/rotas";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const acesso = await exigirEquipe(request);
  if ("erro" in acesso) return acesso.erro;
  return json({ ambiente: ambienteNfe(), notas: ultimasNotas() });
}

export async function POST(request: Request) {
  const acesso = await exigirEquipe(request);
  if ("erro" in acesso) return acesso.erro;
  let pedido: Pedido;
  try {
    pedido = (await request.json()) as Pedido;
  } catch {
    return json({ ok: false, erros: ["Pedido inválido."] }, 400);
  }
  const r = await emitir(pedido, acesso.session.user.name);
  return json(r, r.ok ? 201 : 422);
}
