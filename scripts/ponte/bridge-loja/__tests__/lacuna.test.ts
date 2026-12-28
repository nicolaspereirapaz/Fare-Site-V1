import { GAP_MARGIN_MS, gapMessages } from "../fare_painel.mjs";
import { describe, expect, it } from "vitest";

const at = (iso: string) => Date.parse(iso) / 1000;
const msg = (id: string, remoteJid: string, iso: string, message: unknown = { conversation: "oi" }) => ({ key: { id, remoteJid }, message, messageTimestamp: at(iso) });
const timeOf = (m: { messageTimestamp: number }) => m.messageTimestamp * 1000;

describe("queda da ponte: histórico do pareamento", () => {
  const lastOnline = Date.parse("2026-12-27T13:46:00Z");
  const batch = [
    msg("DEPOIS2", "5511999990000@s.whatsapp.net", "2026-12-28T10:00:00Z"),
    msg("DEPOIS1", "123456789012345@lid", "2026-12-27T20:00:00Z"),
    msg("FOLGA", "5511999990000@s.whatsapp.net", new Date(lastOnline - GAP_MARGIN_MS + 1000).toISOString()),
    msg("ANTES", "5511999990000@s.whatsapp.net", "2026-12-27T13:00:00Z"),
    msg("GRUPO", "120363000000@g.us", "2026-12-28T10:00:00Z"),
    msg("STATUS", "status@broadcast", "2026-12-28T10:00:00Z"),
    msg("VAZIA", "5511999990000@s.whatsapp.net", "2026-12-28T10:00:00Z", null),
  ];

  it("só conversas particulares, desde a última conexão com folga, da mais antiga para a mais nova", () => {
    expect(gapMessages(batch, lastOnline, timeOf).map((m: { key: { id: string } }) => m.key.id)).toEqual(["FOLGA", "DEPOIS1", "DEPOIS2"]);
  });

  it("sem registro de conexão não importa nada (não joga o histórico inteiro no painel)", () => {
    expect(gapMessages(batch, 0, timeOf)).toEqual([]);
    expect(gapMessages(undefined, lastOnline, timeOf)).toEqual([]);
  });
});
