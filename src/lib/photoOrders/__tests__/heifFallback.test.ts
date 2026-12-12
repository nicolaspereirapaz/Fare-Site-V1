// @vitest-environment node
import { spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

const dir = mkdtempSync(path.join(tmpdir(), "heif-"));

// ffmpeg que sempre falha: faz o papel do ffmpeg 7.1 diante do HEIC HDR ("tmap") do iPhone.
vi.mock("@/lib/photoOrders/config", async (original) => ({
  ...(await original<typeof import("@/lib/photoOrders/config")>()),
  FFMPEG: "false",
  UPLOADS_DIR: dir,
}));

const { saveUpload } = await import("@/lib/photoOrders/uploads");

// HEIC 64 × 48 vermelho, feito com heif-enc.
const HEIC = Buffer.from("AAAAHGZ0eXBoZWljAAAAAG1pZjFoZWljbWlhZgAAAX1tZXRhAAAAAAAAACFoZGxyAAAAAAAAAABwaWN0AAAAAAAAAAAAAAAAAAAAACJpbG9jAAAAAERAAAEAAQAAAAABoQABAAAAAAAAAB0AAAAjaWluZgAAAAAAAQAAABVpbmZlAgAAAAABAABodmMxAAAAAA5waXRtAAAAAAABAAAA/WlwcnAAAADdaXBjbwAAAHZodmNDAQNwAAAAkAAAAAAAHvAA/P34+AAADwNgAAEAGEABDAH//wNwAAADAJAAAAMAAAMAHroCQGEAAQAqQgEBA3AAAAMAkAAAAwAAAwAeoCCBBZbq5Ka5uAhoMCAAAAMDIAAAAwAhYgABAAZEAcFzwIkAAAATY29scm5jbHgAAQANAAaAAAAAFGlzcGUAAAAAAAAAQAAAAEAAAAAoY2xhcAAAAEAAAAABAAAAMAAAAAEAAAAAAAAAAv////AAAAACAAAAEHBpeGkAAAAAAwgICAAAABhpcG1hAAAAAAAAAAEAAQWBAgMFhAAAACVtZGF0AAAAGSgBrxOA9SeBP//XJR//AJnh9mRt+efLU8A=", "base64");

const hasHeifDec = spawnSync("heif-dec", ["--version"]).error === undefined;

describe("envio de fotos: HEIC que o ffmpeg recusa", () => {
  it.skipIf(!hasHeifDec)("converte pelo heif-dec", async () => {
    const upload = await saveUpload(new Blob([HEIC]).stream(), "IMG_0001.HEIC");
    expect(upload.convertedFrom).toBe("heic");
    expect([upload.width, upload.height]).toEqual([64, 48]);
  });
});
