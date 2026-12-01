"use client";

import { ArrowRightLeft, Check, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { api, displayName, type Conversation, type Transfer } from "@/components/staff/atendimento/shared";

/** "Transferir": escolhe a pessoa da equipe e escreve o recado; ela recebe um aviso na tela para aceitar ou recusar. */
export function TransferDialog({ conversation, onClose, onSent }: { conversation: Conversation; onClose: () => void; onSent: (conversation: Conversation) => void }) {
  const titleId = useId();
  const [staff, setStaff] = useState<Array<{ id: string; name: string }> | null>(null);
  const [toStaffId, setToStaffId] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const select = useRef<HTMLSelectElement>(null);

  useEffect(() => {
    api<{ staff: Array<{ id: string; name: string }> }>("/api/atendimento/equipe")
      .then((data) => {
        setStaff(data.staff);
        setTimeout(() => select.current?.focus(), 0);
      })
      .catch((loadError: unknown) => setError(loadError instanceof Error ? loadError.message : "Não foi possível carregar a equipe."));
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function send(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const data = await api<{ conversation: Conversation }>(`/api/atendimento/conversas/${conversation.id}`, { method: "PATCH", body: { action: "transferir", toStaffId, note } });
      onSent(data.conversation);
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : "Não foi possível transferir.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="kb-scrim" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div aria-labelledby={titleId} aria-modal="true" className="kb-dialog at-new-dialog" role="dialog">
        <header className="kb-dialog-head">
          <div>
            <h2 id={titleId}>Transferir conversa</h2>
            <p className="at-muted">Com {displayName(conversation)}. A pessoa recebe um aviso na tela para aceitar ou recusar.</p>
          </div>
          <button aria-label="Fechar" className="kb-dialog-close" onClick={onClose} type="button">
            <X aria-hidden="true" size={18} />
          </button>
        </header>
        <form className="kb-dialog-body at-form" onSubmit={(event) => void send(event)}>
          <label>
            Para quem
            <select disabled={!staff} onChange={(event) => setToStaffId(event.target.value)} ref={select} required value={toStaffId}>
              <option value="">{staff ? (staff.length ? "Escolha…" : "Ninguém mais na equipe") : "Carregando…"}</option>
              {staff?.map((member) => (
                <option key={member.id} value={member.id}>{member.name}</option>
              ))}
            </select>
          </label>
          <label>
            Recado
            <textarea maxLength={500} onChange={(event) => setNote(event.target.value)} placeholder="Ex.: Cliente quer orçamento de 50 canecas, já mandou a arte." rows={4} value={note} />
          </label>
          {error ? <p className="at-form-error" role="alert">{error}</p> : null}
          <div className="at-form-actions">
            <button className="at-btn" onClick={onClose} type="button">Cancelar</button>
            <button className="at-btn at-btn-primary" disabled={busy || !toStaffId} type="submit">
              <ArrowRightLeft aria-hidden="true" size={16} /> {busy ? "Enviando…" : "Transferir"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/**
 * Aviso na tela de quem recebe (aceitar / rejeitar) e, para quem pediu, a resposta.
 * Um de cada vez: o primeiro pedido pendente; depois as respostas.
 */
export function TransferPrompt({
  transfers,
  onAnswered,
}: {
  transfers: { incoming: Transfer[]; answered: Transfer[] };
  /** Aceitou: abre a conversa. */
  onAnswered: (transfer: Transfer, accepted: boolean) => void;
}) {
  const titleId = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<ReadonlySet<string>>(() => new Set());
  const incoming = transfers.incoming.find((transfer) => !done.has(transfer.id));
  const answered = incoming ? undefined : transfers.answered.find((transfer) => !done.has(transfer.id));
  const current = incoming ?? answered;
  if (!current) return null;

  async function respond(action: "aceitar" | "recusar" | "ok") {
    if (!current) return;
    setBusy(true);
    setError(null);
    try {
      await api(`/api/atendimento/transferencias/${current.id}`, { method: "POST", body: { action } });
      setDone((ids) => new Set(ids).add(current.id));
      if (action !== "ok") onAnswered(current, action === "aceitar");
    } catch (answerError) {
      setError(answerError instanceof Error ? answerError.message : "Não foi possível responder.");
      // Já respondida (ou cancelada) em outro lugar: some do aviso.
      if (action !== "ok") setDone((ids) => new Set(ids).add(current.id));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="kb-scrim">
      <div aria-labelledby={titleId} aria-modal="true" className="kb-dialog at-new-dialog at-transfer-prompt" role="alertdialog">
        <header className="kb-dialog-head">
          <div>
            <h2 id={titleId}>
              {incoming
                ? `${current.fromStaffName} quer transferir uma conversa para você`
                : current.status === "aceita"
                  ? `${current.toStaffName} aceitou a transferência`
                  : `${current.toStaffName} recusou a transferência`}
            </h2>
            <p className="at-muted">
              Conversa com <strong>{current.contactName}</strong>.
              {answered && current.status === "recusada" ? " A conversa continua com você." : null}
            </p>
          </div>
        </header>
        <div className="kb-dialog-body at-form">
          {incoming && current.note ? <blockquote className="at-transfer-note">{current.note}</blockquote> : null}
          {error ? <p className="at-form-error" role="alert">{error}</p> : null}
          <div className="at-form-actions">
            {incoming ? (
              <>
                <button className="at-btn" disabled={busy} onClick={() => void respond("recusar")} type="button">
                  <X aria-hidden="true" size={16} /> Rejeitar
                </button>
                <button autoFocus className="at-btn at-btn-primary" disabled={busy} onClick={() => void respond("aceitar")} type="button">
                  <Check aria-hidden="true" size={16} /> Aceitar
                </button>
              </>
            ) : (
              <button autoFocus className="at-btn at-btn-primary" disabled={busy} onClick={() => void respond("ok")} type="button">OK</button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
