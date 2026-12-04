"use client";

import { STAFF_PAYMENT_LABELS, type PaymentForm } from "@/components/staff/paymentFieldsShared";

/** Venda na hora: paga por completo no balcão. Só a forma de pagamento (e as parcelas no crédito). */
export const SALE_PAYMENT_METHODS = ["pix", "dinheiro", "cartao_debito", "cartao_credito"] as const;

export function SaleFields({ value, onChange, total }: { value: PaymentForm; onChange: (value: PaymentForm) => void; total: number }) {
  const brl = total.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  return (
    <section className="qe-card">
      <h2>Pagamento</h2>
      <p className="qe-hint">Venda paga na hora e retirada no balcão: {brl}. Vai direto para Entregue, sem passar pelo quadro.</p>
      <div className="qe-grid-3">
        <label className="qe-field">
          <span>Forma de pagamento</span>
          <select onChange={(event) => onChange({ ...value, paymentMethod: event.target.value as PaymentForm["paymentMethod"], installments: "1" })} value={value.paymentMethod}>
            {SALE_PAYMENT_METHODS.map((method) => <option key={method} value={method}>{STAFF_PAYMENT_LABELS[method]}</option>)}
          </select>
        </label>
        {value.paymentMethod === "cartao_credito" ? (
          <label className="qe-field">
            <span>Parcelas</span>
            <select onChange={(event) => onChange({ ...value, installments: event.target.value })} value={value.installments}>
              {Array.from({ length: 12 }, (_, i) => String(i + 1)).map((n) => <option key={n} value={n}>{n}x</option>)}
            </select>
          </label>
        ) : null}
      </div>
    </section>
  );
}
