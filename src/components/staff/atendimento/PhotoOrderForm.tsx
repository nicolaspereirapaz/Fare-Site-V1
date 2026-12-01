"use client";

import { Printer } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, type Conversation, type LinkedCustomer } from "@/components/staff/atendimento/shared";

type Created = { code: string; orderId: string | null; photos: number; totalCents: number; prazo: string; linkUrl: string | null };

/** Começo do pedido: tudo em 10x15 brilho, retirada na loja. Tamanhos, cópias e preço se escolhem no editor. */
const START = { sizeId: "10x15", paper: "brilho", delivery: "retirada" } as const;

/**
 * Pedido de revelação com as fotos escolhidas na janela de mídias: cria o pedido na hora e abre o editor das fotos
 * em modo equipe (outra aba), onde se escolhem os tamanhos (foto a foto, ou duplicada em outro tamanho), cópias e preço.
 * Só pergunta algo se o contato tiver mais de um cadastro (qual é o cliente do pedido).
 */
export function PhotoOrderForm({
  conversation,
  customers,
  messageIds,
  onCancel,
}: {
  conversation: Conversation;
  customers: LinkedCustomer[] | null;
  messageIds: string[];
  onCancel: () => void;
}) {
  const [customerRef, setCustomerRef] = useState(customers?.[0]?.ref ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<Created | null>(null);
  const started = useRef(false);

  const create = useCallback(
    async (ref: string) => {
      // Abre a aba logo (ainda dentro do clique; depois do await o navegador bloqueia o pop-up).
      const tab = window.open("about:blank", "_blank");
      setBusy(true);
      setError(null);
      try {
        const order = await api<Created>(`/api/atendimento/conversas/${conversation.id}/pedido-fotos`, {
          method: "POST",
          body: { messageIds, ...START, customerRef: ref },
        });
        if (tab && order.linkUrl) tab.location.href = order.linkUrl;
        else tab?.close();
        setCreated(order);
      } catch (createError) {
        tab?.close();
        setError(createError instanceof Error ? createError.message : "Não foi possível criar o pedido.");
      } finally {
        setBusy(false);
      }
    },
    [conversation.id, messageIds],
  );

  // Um cadastro só: cria assim que abre (o clique em "Criar pedido de fotos" ainda vale para abrir a aba).
  useEffect(() => {
    if (started.current || customers?.length !== 1) return;
    started.current = true;
    void create(customers[0].ref);
  }, [create, customers]);

  if (created) {
    return (
      <div className="at-order-form is-done" role="status">
        <strong>Pedido {created.code} criado</strong> — {created.photos} foto(s).{" "}
        {created.linkUrl ? "O editor abriu em outra aba: lá você escolhe os tamanhos, cópias e preços e salva. Desconto e pagamento ficam no pedido." : created.prazo}
        <span className="at-order-actions">
          {created.linkUrl ? (
            <a className="at-btn at-btn-primary" href={created.linkUrl} rel="noopener" target="_blank">
              Abrir editor
            </a>
          ) : null}
          {created.orderId ? (
            <a className={`at-btn${created.linkUrl ? "" : " at-btn-primary"}`} href={`/equipe/pedidos/${created.orderId}`} rel="noopener" target="_blank">
              Abrir pedido
            </a>
          ) : null}
          <button className="at-btn at-btn-quiet" onClick={onCancel} type="button">
            Fechar
          </button>
        </span>
      </div>
    );
  }

  if (customers && !customers.length) {
    return (
      <div className="at-order-form" role="alert">
        Para criar o pedido, o cliente precisa de cadastro. Feche esta janela e use <strong>Cadastrar cliente</strong> na lateral da conversa.
        <span className="at-order-actions">
          <button className="at-btn at-btn-quiet" onClick={onCancel} type="button">
            Voltar
          </button>
        </span>
      </div>
    );
  }

  // Criando (um cadastro só) ou esperando os cadastros carregarem.
  if (!customers || customers.length === 1) {
    return (
      <div className="at-order-form" role="status">
        <strong className="at-order-title">
          <Printer aria-hidden="true" size={16} /> {error ? "Não deu para criar o pedido" : `Criando o pedido com ${messageIds.length} foto(s)… (pode levar um minuto)`}
        </strong>
        {error ? <p className="at-form-error" role="alert">{error}</p> : null}
        <span className="at-order-actions">
          <button className="at-btn at-btn-quiet" disabled={busy} onClick={onCancel} type="button">
            {error ? "Fechar" : "Cancelar"}
          </button>
          {error && customers ? (
            <button className="at-btn at-btn-primary" disabled={busy} onClick={() => void create(customers[0].ref)} type="button">
              Tentar de novo
            </button>
          ) : null}
        </span>
      </div>
    );
  }

  return (
    <form
      className="at-order-form"
      onSubmit={(event) => {
        event.preventDefault();
        void create(customerRef || customers[0].ref);
      }}
    >
      <strong className="at-order-title">
        <Printer aria-hidden="true" size={16} /> Pedido de revelação com {messageIds.length} foto(s)
      </strong>
      <div className="at-order-fields">
        <label>
          Cliente
          <select onChange={(event) => setCustomerRef(event.target.value)} value={customerRef || customers[0].ref}>
            {customers.map((customer) => (
              <option key={customer.ref} value={customer.ref}>
                {customer.name}
                {customer.company ? ` (${customer.company})` : ""}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="at-muted">Este WhatsApp tem mais de um cadastro: escolha de quem é o pedido. Tamanhos, cópias e preços você escolhe no editor.</p>
      {error ? <p className="at-form-error" role="alert">{error}</p> : null}
      <span className="at-order-actions">
        <button className="at-btn at-btn-quiet" disabled={busy} onClick={onCancel} type="button">
          Cancelar
        </button>
        <button className="at-btn at-btn-primary" disabled={busy} type="submit">
          {busy ? "Criando pedido… (pode levar um minuto)" : "Criar e abrir editor"}
        </button>
      </span>
    </form>
  );
}
