import { createServer } from "node:http";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { afterEach, describe, expect, it } from "vitest";
import { FarePainel } from "../fare_painel.mjs";

describe("mídia recebida do WhatsApp pela ponte", () => {
  const dirs: string[] = [];
  afterEach(() => dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true })));

  it("guarda o download em stream no disco e repassa ao site em stream, inteiro", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "ponte-midia-"));
    dirs.push(dir);
    const received: Array<{ bytes: number; url: string }> = [];
    const site = createServer((req, res) => {
      let bytes = 0;
      req.on("data", (chunk: Buffer) => (bytes += chunk.length));
      req.on("end", () => { received.push({ bytes, url: String(req.url) }); res.writeHead(201).end("{}"); });
    });
    await new Promise<void>((resolve) => site.listen(0, "127.0.0.1", resolve));
    try {
      const painel = new FarePainel({ siteUrl: `http://127.0.0.1:${(site.address() as { port: number }).port}`, token: "tk", mediaDir: dir }, { log: { warn() {} } as unknown as Console });
      const chunks = Array.from({ length: 40 }, () => Buffer.alloc(256 * 1024, 3));
      const media = await painel.storeMedia(Readable.from(chunks), "ABC1", { kind: "documento", mime: "application/pdf", fileName: "ARQUIVO.pdf" });
      expect(media).toMatchObject({ kind: "documento", fileName: "ARQUIVO.pdf" });
      await painel.forward({ externalId: "ABC1", chatId: "1@lid", phone: "55119", text: "", media });
      expect(received).toEqual([{ bytes: 40 * 256 * 1024, url: "/api/atendimento/upload/whatsapp" }]);
      expect(existsSync(media.path)).toBe(false);
    } finally {
      site.close();
    }
  });

  it("download que falha no meio não deixa arquivo pela metade na fila", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "ponte-midia-"));
    dirs.push(dir);
    const painel = new FarePainel({ siteUrl: "http://127.0.0.1:9", token: "tk", mediaDir: dir }, { log: { warn() {} } as unknown as Console });
    const broken = new Readable({ read() { this.push(Buffer.alloc(1024)); this.destroy(new Error("caiu")); } });
    await expect(painel.storeMedia(broken, "X1", { kind: "documento", mime: "application/pdf", fileName: "a.pdf" })).rejects.toThrow("caiu");
    expect(existsSync(path.join(dir, "X1.pdf"))).toBe(false);
  });
});
