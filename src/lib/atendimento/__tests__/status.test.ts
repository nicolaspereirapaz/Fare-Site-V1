import { describe, expect, it } from "vitest";
import { AtendimentoError } from "@/lib/atendimento/repository";
import { postWhatsAppStatus } from "@/lib/atendimento/whatsapp";

const bridge = { url: "http://ponte.local", token: "tk" };
const fakeBridge = (status = 200, body: object = { success: true, contatos: 42 }) => {
  const calls: Array<{ url: string; headers: Record<string, string>; size: number }> = [];
  const fetcher = (async (url: string, init: RequestInit) => {
    calls.push({ url, headers: init.headers as Record<string, string>, size: (init.body as Uint8Array).length });
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { calls, fetcher };
};

describe("Status do WhatsApp pelo painel", () => {
  it("texto: vai para a ponte com cor e texto codificado", async () => {
    const { calls, fetcher } = fakeBridge();
    expect(await postWhatsAppStatus({ kind: "texto", text: "  Promoção de Natal! ", color: "#128C7E" }, bridge, fetcher)).toEqual({ contatos: 42 });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("http://ponte.local/fare/painel/status");
    expect(calls[0].headers).toMatchObject({ "x-fare-token": "tk", "x-kind": "texto", "x-text": encodeURIComponent("Promoção de Natal!"), "x-color": "#128C7E" });
    expect(calls[0].size).toBe(0);
  });

  it("foto: manda o arquivo; cor inválida não vai", async () => {
    const { calls, fetcher } = fakeBridge();
    await postWhatsAppStatus({ kind: "imagem", mime: "image/jpeg", text: "", file: new Uint8Array([1, 2, 3]) }, bridge, fetcher);
    expect(calls[0].headers).toMatchObject({ "x-kind": "imagem", "x-mime": "image/jpeg", "content-type": "image/jpeg" });
    expect(calls[0].headers["x-color"]).toBeUndefined();
    expect(calls[0].size).toBe(3);
  });

  it("recusa antes da ponte: texto vazio, tipo errado, arquivo vazio, sem ponte", async () => {
    const { calls, fetcher } = fakeBridge();
    await expect(postWhatsAppStatus({ kind: "texto", text: "  ", color: "" }, bridge, fetcher)).rejects.toThrow(AtendimentoError);
    await expect(postWhatsAppStatus({ kind: "texto", text: "x".repeat(701), color: "" }, bridge, fetcher)).rejects.toThrow(AtendimentoError);
    await expect(postWhatsAppStatus({ kind: "imagem", mime: "application/pdf", text: "", file: new Uint8Array([1]) }, bridge, fetcher)).rejects.toThrow(AtendimentoError);
    await expect(postWhatsAppStatus({ kind: "video", mime: "video/mp4", text: "", file: new Uint8Array() }, bridge, fetcher)).rejects.toThrow(AtendimentoError);
    await expect(postWhatsAppStatus({ kind: "texto", text: "oi", color: "" }, null, fetcher)).rejects.toThrow("WhatsApp não configurado");
    expect(calls).toHaveLength(0);
  });

  it("erro da ponte vira mensagem clara", async () => {
    await expect(postWhatsAppStatus({ kind: "texto", text: "oi", color: "" }, bridge, fakeBridge(404, {}).fetcher)).rejects.toThrow("precisa atualizar");
    await expect(postWhatsAppStatus({ kind: "texto", text: "oi", color: "" }, bridge, fakeBridge(503, { error: "Not connected to WhatsApp" }).fetcher)).rejects.toThrow("Not connected to WhatsApp");
  });
});
