import { json, staffList, withStaff } from "@/lib/atendimento/server";

export const dynamic = "force-dynamic";

/** Pessoas da equipe para transferir a conversa (sem quem está pedindo). */
export const GET = withStaff((staff) => json({ staff: staffList().filter((member) => member.id !== staff.id) }));
