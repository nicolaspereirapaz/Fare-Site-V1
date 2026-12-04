import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createDirectOrder, type DirectOrderInput } from "@/lib/orders/payments";
import { duePickupNotices } from "@/lib/orders/pickupNotice";
import { findOrderById, listOrderStatusHistory } from "@/lib/orders/repository";
import { NO_CUSTOMER_OWNER } from "@/lib/quotes/quoteCode";

/** "Nova venda": total 2 × R$ 10 − 10% = R$ 18,00, pago na hora. */
const venda: DirectOrderInput = {
  userId: NO_CUSTOMER_OWNER, idempotencyKey: "venda-1",
  customer: { name: "Venda balcão" },
  items: [{ id: "item-1", productName: "Foto", slug: "foto", quantity: 2, selections: {}, artworkName: null, unitPrice: 10 }],
  discount: { type: "percent", value: 10 }, paymentMethod: "dinheiro",
  actorId: "staff-1", actorName: "Maria", internalNotes: "",
  deliveryDate: "2026-12-03", deliveryMode: "retirada", installments: null, dueDate: null,
  payment: { amountCents: 1800, paidAt: "2026-12-03" },
  sale: true,
};

describe("venda na hora", () => {
  let db: DatabaseSync;
  beforeEach(() => { db = new DatabaseSync(":memory:"); });
  afterEach(() => db.close());

  it("nasce Entregue, com histórico Finalizado e depois Retirado, pago por completo, sem cliente", () => {
    const order = createDirectOrder(db, venda);
    expect(order.status).toBe("concluido");
    expect(findOrderById(db, order.id)).toMatchObject({ status: "concluido", userId: NO_CUSTOMER_OWNER, totalCents: 1800 });
    const passos = listOrderStatusHistory(db, order.id).map((h) => `${h.previousStatus}>${h.nextStatus}`);
    expect(passos).toEqual(["aguardando_pagamento>aguardando_retirada", "aguardando_retirada>concluido"]);
    expect(db.prepare("SELECT SUM(amount_cents) AS pago FROM fare_order_payments WHERE order_id = ?").get(order.id)).toMatchObject({ pago: 1800 });
  });

  it("não gera aviso de pedido pronto no WhatsApp", () => {
    createDirectOrder(db, venda);
    expect(duePickupNotices(db, new Date(Date.now() + 3_600_000))).toEqual([]);
  });

  it.each([
    ["pagamento parcial", { payment: { amountCents: 1000, paidAt: "2026-12-03" } }],
    ["sem pagamento", { payment: { amountCents: 0, paidAt: null } }],
    ["paga na retirada", { paymentOnPickup: true, payment: { amountCents: 0, paidAt: null } }],
    ["com entrega", { deliveryMode: "entrega" }],
  ])("recusa %s sem gravar nada", (_nome, patch) => {
    expect(() => createDirectOrder(db, { ...venda, ...patch } as DirectOrderInput)).toThrow();
    expect(db.prepare("SELECT count(*) AS n FROM fare_orders").get()).toMatchObject({ n: 0 });
  });

  it("repetir o envio não cria outra venda", () => {
    const a = createDirectOrder(db, venda);
    const b = createDirectOrder(db, venda);
    expect(b.id).toBe(a.id);
    expect(db.prepare("SELECT count(*) AS n FROM fare_orders").get()).toMatchObject({ n: 1 });
  });
});
