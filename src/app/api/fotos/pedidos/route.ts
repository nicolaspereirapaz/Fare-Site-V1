import { database } from "@/lib/auth";
import { getStoreSession } from "@/lib/auth/storeSession";
import { PhotoOrderError, createPhotoOrder, photoOrderSummaryLines, type PhotoOrderInput } from "@/lib/photoOrders/finalize";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Espaço enviado enquanto a pasta é montada: a Cloudflare corta (524, página HTML) quem fica 100 s sem mandar nada. */
const KEEPALIVE_MS = 15_000;

/**
 * Finaliza o pedido de fotos: precisa de conta (a pasta leva o nome e o número do cliente).
 * Com muitas fotos a pasta leva minutos: a resposta sai na hora (200) com espaços até o JSON do fim,
 * que é o resultado ou `{ error }` (espaço antes do JSON não atrapalha o JSON.parse).
 */
export async function POST(request: Request) {
  const session = await getStoreSession({ headers: request.headers });
  if (!session) return Response.json({ error: "Entre na sua conta para finalizar." }, { status: 401 });
  let input: PhotoOrderInput;
  try {
    input = (await request.json()) as PhotoOrderInput;
  } catch {
    return Response.json({ error: "Pedido inválido." }, { status: 400 });
  }
  const result = (async () => {
    try {
      const { order, customerNumber, whatsappUrl, prazo } = await createPhotoOrder(database, session.user, input);
      return { code: order.code, customerNumber, url: whatsappUrl, summary: photoOrderSummaryLines(order, prazo) };
    } catch (error) {
      if (error instanceof PhotoOrderError) return { error: error.message };
      console.error("[fotos] pedido falhou", error);
      return { error: "Não foi possível montar o pedido agora. Tente de novo." };
    }
  })();
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      // Cliente que fecha a página cancela o stream: escrever depois disso lança erro (o pedido segue no servidor).
      const send = (text: string) => {
        try {
          controller.enqueue(encoder.encode(text));
        } catch {}
      };
      const timer = setInterval(() => send(" "), KEEPALIVE_MS);
      send(JSON.stringify(await result));
      clearInterval(timer);
      try {
        controller.close();
      } catch {}
    },
  });
  return new Response(body, { headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
}
