import { quotedIdOf, quotedStatusOf, statusAudience, statusPayload, statusQuoteId } from "../fare_painel.mjs";
import { describe, expect, it } from "vitest";

describe("Status do WhatsApp pelo painel", () => {
  it("público: contatos particulares pelo telefone, sem grupos, sem repetir, com a própria loja", () => {
    const chats = new Map([
      ["5511988887777@s.whatsapp.net", "5511988887777"],
      ["123456789012345@lid", "5511988887777"],
      ["99887766@lid", "5521977776666"],
      ["120363000000@g.us", "120363000000"],
      ["555@lid", ""],
      // Sem telefone conhecido o "telefone" é o próprio LID: vai pelo LID (como número falso zerava o Status de todos).
      ["221607578603707@lid", "221607578603707"],
    ]);
    expect(statusAudience(chats, "5511900001111:12@s.whatsapp.net")).toEqual([
      "5511988887777@s.whatsapp.net",
      "5521977776666@s.whatsapp.net",
      "221607578603707@lid",
      "5511900001111@s.whatsapp.net",
    ]);
  });

  it("resposta ao Status: cita o Status pelo id da conversa e acha a foto citada", () => {
    const image = { mimetype: "image/jpeg", caption: "Canecas" };
    const reply = { extendedTextMessage: { text: "quanto?", contextInfo: { stanzaId: "ST1", remoteJid: "status@broadcast", quotedMessage: { imageMessage: image } } } };
    expect(quotedIdOf(reply, "5511977776666@s.whatsapp.net")).toBe(statusQuoteId("ST1", "5511977776666@s.whatsapp.net"));
    expect(statusQuoteId("ST1", "5511977776666@s.whatsapp.net")).toBe("status-ST1-5511977776666");
    expect(quotedStatusOf(reply)?.quotedMessage).toEqual({ imageMessage: image });
    // Resposta comum: id da mensagem citada, sem Status.
    const normal = { extendedTextMessage: { text: "ok", contextInfo: { stanzaId: "M1", remoteJid: "5511977776666@s.whatsapp.net" } } };
    expect(quotedIdOf(normal, "5511977776666@s.whatsapp.net")).toBe("M1");
    expect(quotedStatusOf(normal)).toBeNull();
  });

  it("conteúdo: texto, foto ou vídeo; resto recusado", () => {
    const file = Buffer.from("x");
    expect(statusPayload(null, { kind: "texto", mime: "", text: "Promoção!" })).toEqual({ text: "Promoção!" });
    expect(statusPayload(null, { kind: "texto", mime: "", text: "" })).toBeNull();
    expect(statusPayload(file, { kind: "imagem", mime: "image/jpeg", text: "" })).toEqual({ image: file, caption: undefined, mimetype: "image/jpeg" });
    expect(statusPayload(file, { kind: "video", mime: "video/mp4", text: "Novidade" })).toEqual({ video: file, caption: "Novidade", mimetype: "video/mp4" });
    expect(statusPayload(file, { kind: "imagem", mime: "application/pdf", text: "" })).toBeNull();
    expect(statusPayload(Buffer.alloc(0), { kind: "imagem", mime: "image/png", text: "" })).toBeNull();
  });
});
