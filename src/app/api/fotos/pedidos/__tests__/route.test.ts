// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

const createPhotoOrder = vi.fn();
vi.mock("@/lib/auth", () => ({ database: {} }));
vi.mock("@/lib/auth/storeSession", () => ({ getStoreSession: vi.fn(async () => ({ user: { id: "u1" } })) }));
vi.mock("@/lib/photoOrders/finalize", () => ({
  createPhotoOrder: (...args: unknown[]) => createPhotoOrder(...args),
  photoOrderSummaryLines: () => ["Pedido de fotos PED-0001:"],
  PhotoOrderError: class PhotoOrderError extends Error {},
}));

const post = async () => {
  const { POST } = await import("../route");
  return POST(new Request("http://x/api/fotos/pedidos", { method: "POST", body: JSON.stringify({ photos: [] }) }));
};

describe("POST /api/fotos/pedidos", () => {
  afterEach(() => {
    vi.useRealTimers();
    createPhotoOrder.mockReset();
  });

  it("pedido demorado: manda espaços antes do JSON, que continua válido (Cloudflare corta em 100 s sem nada)", async () => {
    vi.useFakeTimers();
    let finish!: (value: unknown) => void;
    createPhotoOrder.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const response = await post();
    expect(response.status).toBe(200);
    const reader = response.body!.getReader();
    await vi.advanceTimersByTimeAsync(31_000);
    const chunks: string[] = [];
    const decoder = new TextDecoder();
    finish({ order: { code: "PED-0001" }, customerNumber: 7, whatsappUrl: "#wa", prazo: null });
    for (let read = await reader.read(); !read.done; read = await reader.read()) chunks.push(decoder.decode(read.value));
    const text = chunks.join("");
    expect(text.startsWith("  {")).toBe(true);
    expect(JSON.parse(text)).toEqual({ code: "PED-0001", customerNumber: 7, url: "#wa", summary: ["Pedido de fotos PED-0001:"] });
  });

  it("erro ao montar: vem no corpo como { error }", async () => {
    createPhotoOrder.mockRejectedValue(new Error("disco cheio"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const data = await (await post()).json();
    expect(data).toEqual({ error: "Não foi possível montar o pedido agora. Tente de novo." });
  });
});
