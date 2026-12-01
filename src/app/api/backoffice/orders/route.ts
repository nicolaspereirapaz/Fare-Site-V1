import { database } from "@/lib/auth";
import { staffDatabase } from "@/lib/staff/auth";
import { readStaffSession } from "@/lib/staff/server";
import { createListBackofficeOrdersHandler } from "@/lib/backoffice/access";
import { listAllOrders, listOrderStatusHistory } from "@/lib/orders/repository";
import { getOrderFinance } from "@/lib/orders/payments";
import { getPickupNotice } from "@/lib/orders/pickupNotice";
import { isProfessional } from "@/lib/professional";
import { photoOrderCreator } from "@/lib/photoOrders/repository";

export const dynamic = "force-dynamic";

/** Nome de quem mudou a situação (conta da equipe), para o histórico dos detalhes. */
function staffName(actorId: string): string {
  if (actorId === "temporary-open-admin") return "Acesso temporário — sem autenticação";
  if (actorId === "teste") return "Teste";
  if (actorId === "sistema") return "Sistema";
  const row = staffDatabase.prepare("SELECT name FROM user WHERE id = ?").get(actorId) as { name: string } | undefined;
  return row?.name ?? "Equipe";
}

export const GET = createListBackofficeOrdersHandler(
  readStaffSession,
  () => listAllOrders(database),
  (order) => listOrderStatusHistory(database, order.id).map((entry) => ({
    status: entry.nextStatus,
    from: entry.previousStatus,
    at: entry.createdAt,
    by: staffName(entry.actorId),
  })),
  (order) => getOrderFinance(database, order.id),
  (order) => isProfessional(database, order.userId),
  (order) => (order.status === "aguardando_retirada" ? getPickupNotice(database, order.id) : null),
  (order) => photoOrderCreator(database, order.id),
);
