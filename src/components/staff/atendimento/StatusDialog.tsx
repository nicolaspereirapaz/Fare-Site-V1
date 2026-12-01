"use client";

import { CircleDashed, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

/** Cores de fundo do Status de texto (as do próprio WhatsApp). */
const COLORS = ["#075E54", "#128C7E", "#25D366", "#34B7F1", "#7E57C2", "#E91E63", "#FF7043", "#263238"];
const TEXT_MAX = 700;

/**
 * "Status": a loja posta um Status no WhatsApp (texto com fundo colorido, ou foto/vídeo com legenda).
 * Vai para todos os clientes que já falaram com a loja; só aparece para quem tem o número da loja salvo.
 */
export function StatusDialog({ onClose, onPosted }: { onClose: () => void; onPosted: (contatos: number) => void }) {
  const titleId = useId();
  const [chosen, setChosen] = useState<{ file: File; preview: string } | null>(null);
  const file = chosen?.file ?? null;
  const preview = chosen?.preview ?? null;
  // Prévia de arquivo trocado ou da janela fechada: libera a memória.
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  const [text, setText] = useState("");
  const [color, setColor] = useState(COLORS[0]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const textInput = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    textInput.current?.focus();
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && !busy && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  const kind = !file ? "texto" : file.type.startsWith("video/") ? "video" : "imagem";

  function pick(event: React.ChangeEvent<HTMLInputElement>) {
    const picked = event.target.files?.[0];
    event.target.value = "";
    if (!picked) return;
    if (!/^(image|video)\//.test(picked.type)) return setError("Status aceita só foto ou vídeo.");
    setError(null);
    setChosen({ file: picked, preview: URL.createObjectURL(picked) });
  }

  async function post(event: React.FormEvent) {
    event.preventDefault();
    if (!window.confirm("Postar este Status no WhatsApp da loja? Todos os clientes que já falaram com a loja vão poder ver.")) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/atendimento/upload/status", {
        method: "POST",
        cache: "no-store",
        headers: {
          "content-type": file ? file.type : "application/octet-stream",
          "x-kind": kind,
          "x-text": encodeURIComponent(text.trim()),
          ...(file ? {} : { "x-color": color }),
        },
        body: file ?? new Uint8Array(),
      });
      const data = (await response.json().catch(() => ({}))) as { contatos?: number; message?: string };
      if (!response.ok) throw new Error(data.message || "Não foi possível postar o Status.");
      onPosted(data.contatos ?? 0);
    } catch (postError) {
      setError(postError instanceof Error ? postError.message : "Não foi possível postar o Status.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="kb-scrim" onMouseDown={(event) => event.target === event.currentTarget && !busy && onClose()}>
      <div aria-labelledby={titleId} aria-modal="true" className="kb-dialog at-new-dialog" role="dialog">
        <header className="kb-dialog-head">
          <div>
            <h2 id={titleId}>Postar Status</h2>
            <p className="at-muted">Texto, foto ou vídeo no Status do WhatsApp da loja. Some sozinho em 24 h.</p>
          </div>
          <button aria-label="Fechar" className="kb-dialog-close" disabled={busy} onClick={onClose} type="button">
            <X aria-hidden="true" size={18} />
          </button>
        </header>
        <form className="kb-dialog-body at-form" onSubmit={(event) => void post(event)}>
          {file ? (
            <div className="at-status-preview">
              {kind === "video" ? (
                <video controls muted src={preview ?? undefined} />
              ) : (
                // eslint-disable-next-line @next/next/no-img-element -- prévia local (blob:) do arquivo escolhido
                <img alt="Prévia do Status" src={preview ?? undefined} />
              )}
              <button className="at-btn" disabled={busy} onClick={() => setChosen(null)} type="button">Tirar {kind === "video" ? "vídeo" : "foto"}</button>
            </div>
          ) : (
            <div className="at-status-text" style={{ background: color }}>{text.trim() || "Seu texto aparece assim"}</div>
          )}
          <label>
            {file ? "Legenda (opcional)" : "Texto"}
            <textarea maxLength={TEXT_MAX} onChange={(event) => setText(event.target.value)} ref={textInput} rows={3} value={text} />
          </label>
          {file ? null : (
            <div aria-label="Cor de fundo" className="at-status-colors" role="radiogroup">
              {COLORS.map((value) => (
                <button aria-checked={color === value} aria-label={`Cor ${value}`} key={value} onClick={() => setColor(value)} role="radio" style={{ background: value }} type="button" />
              ))}
            </div>
          )}
          <label className="at-btn at-status-file">
            {file ? "Trocar foto/vídeo" : "Usar foto ou vídeo"}
            <input accept="image/*,video/*" disabled={busy} hidden onChange={pick} type="file" />
          </label>
          <p className="at-muted">Vai para todos os clientes que já falaram com a loja (só vê quem tem o número da loja salvo).</p>
          {error ? <p className="at-form-error" role="alert">{error}</p> : null}
          <div className="at-form-actions">
            <button className="at-btn" disabled={busy} onClick={onClose} type="button">Cancelar</button>
            <button className="at-btn at-btn-primary" disabled={busy || (!file && !text.trim())} type="submit">
              <CircleDashed aria-hidden="true" size={16} /> {busy ? "Postando… (pode levar alguns minutos)" : "Postar"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
