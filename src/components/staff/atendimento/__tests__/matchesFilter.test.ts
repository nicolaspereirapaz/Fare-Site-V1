import { describe, expect, it } from "vitest";
import { matchesFilter } from "@/components/staff/atendimento/ConversationView";
import type { Conversation } from "@/lib/atendimento/types";

const conv = (status: Conversation["status"], assignedStaffId: string | null) => ({ status, assignedStaffId, unread: 0 }) as Conversation;

describe("filtro Meus do atendimento", () => {
  it("só conversas abertas que estão com quem está logado", () => {
    expect(matchesFilter(conv("em_atendimento", "eu"), "meus", "eu")).toBe(true);
    expect(matchesFilter(conv("aguardando_orcamento", "eu"), "meus", "eu")).toBe(true);
    expect(matchesFilter(conv("finalizada", "eu"), "meus", "eu")).toBe(false);
    expect(matchesFilter(conv("em_atendimento", "outro"), "meus", "eu")).toBe(false);
    expect(matchesFilter(conv("em_atendimento", null), "meus", "eu")).toBe(false);
  });
});
