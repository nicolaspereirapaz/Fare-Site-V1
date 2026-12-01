"use client";

import "@/components/staff/quoteEditor.css";
import "@/components/staff/atendimento/atendimento.css";
import "@/components/staff/atendimento/atendimento-dark.css";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Bell, BellOff, Bot, BotOff, CircleDashed, MessageSquarePlus, LayoutGrid, MessagesSquare, Search, TriangleAlert, Zap } from "lucide-react";
import { ConversationView, matchesQuery } from "@/components/staff/atendimento/ConversationView";
import { ConversationsKanban } from "@/components/staff/atendimento/ConversationsKanban";
import { QuickRepliesDialog } from "@/components/staff/atendimento/QuickRepliesDialog";
import { NewConversationDialog } from "@/components/staff/atendimento/NewConversationDialog";
import { StatusDialog } from "@/components/staff/atendimento/StatusDialog";
import { TransferPrompt } from "@/components/staff/atendimento/TransferDialog";
import { AiEnabledContext } from "@/components/staff/atendimento/aiStatus";
import { api, displayName, type Conversation, type QuickReply, type StaffUser, type Transfer } from "@/components/staff/atendimento/shared";

type Transfers = { incoming: Transfer[]; answered: Transfer[] };
const NO_TRANSFERS: Transfers = { incoming: [], answered: [] };
import type { ConversationStatus } from "@/lib/atendimento/types";

type View = "conversas" | "quadro";

const noSubscribe = () => () => undefined;

/** Notificação do computador (se o vendedor permitiu), sem som; clicar abre a conversa. */
function notifyDesktop(items: Array<{ conversation: Conversation; title: string }>, onOpen: (id: string) => void) {
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
  for (const { conversation, title } of items) {
    const notification = new Notification(title, { body: conversation.lastMessagePreview || conversation.handoffReason || "", tag: `atendimento-${conversation.id}`, silent: true });
    notification.onclick = () => {
      window.focus();
      onOpen(conversation.id);
    };
  }
}
const readPermission = (): NotificationPermission | "unsupported" => (typeof Notification === "undefined" ? "unsupported" : Notification.permission);

/** Página Atendimento: lista de conversas (estilo WhatsApp Web) ou quadro Kanban, com aviso de mensagem nova. */
export function AtendimentoApp({
  me,
  initialView,
  initialConversation,
  initialContact,
}: {
  me: StaffUser;
  initialView: View;
  initialConversation?: string;
  /** Número sem conversa (vindo do pedido/cadastro): abre "Nova conversa" já preenchida. */
  initialContact?: { phone: string; name: string };
}) {
  const [view, setView] = useState<View>(initialView);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(initialConversation ?? null);
  const [quickReplies, setQuickReplies] = useState<QuickReply[]>([]);
  const [editingReplies, setEditingReplies] = useState(false);
  const [search, setSearch] = useState("");
  const [aiOn, setAiOn] = useState(false);
  const [starting, setStarting] = useState(Boolean(initialContact));
  const [contact, setContact] = useState(initialContact);
  const closeStart = useCallback(() => {
    setStarting(false);
    setContact(undefined);
  }, []);
  const onStarted = useCallback((conversation: Conversation) => {
    setStarting(false);
    setContact(undefined);
    setConversations((list) => [conversation, ...list.filter((entry) => entry.id !== conversation.id)]);
    setSelectedId(conversation.id);
    setView("conversas");
  }, []);
  const [aiBusy, setAiBusy] = useState(false);
  const [postingStatus, setPostingStatus] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const closeStatus = useCallback(() => setPostingStatus(false), []);
  const onStatusPosted = useCallback((contatos: number) => {
    setPostingStatus(false);
    setNotice(`Status postado no WhatsApp da loja (enviado para ${contatos} contatos).`);
  }, []);

  async function toggleAi() {
    const next = !aiOn;
    if (next && !window.confirm("Ligar a IA? Ela vai responder sozinha os clientes que estiverem em \"IA atendendo\".")) return;
    setAiBusy(true);
    try {
      setAiOn((await api<{ aiEnabled: boolean }>("/api/atendimento/config", { method: "PATCH", body: { aiEnabled: next } })).aiEnabled);
    } catch (toggleError) {
      setError(toggleError instanceof Error ? toggleError.message : "Não foi possível mudar a IA.");
    } finally {
      setAiBusy(false);
    }
  }
  const [busyIds, setBusyIds] = useState<ReadonlySet<string>>(() => new Set());
  const [transfers, setTransfers] = useState<Transfers>(NO_TRANSFERS);
  const seenTransfers = useRef<Set<string>>(new Set());
  const permission = useSyncExternalStore(noSubscribe, readPermission, () => "default" as const);
  const [askedPermission, setAskedPermission] = useState<NotificationPermission | null>(null);
  const alerts = askedPermission ?? permission;
  const unreadById = useRef<Map<string, number> | null>(null);
  const selectedRef = useRef<string | null>(selectedId);
  useEffect(() => {
    selectedRef.current = selectedId;
  }, [selectedId]);

  const openFromAlert = useCallback((id: string) => {
    setView("conversas");
    setSelectedId(id);
  }, []);

  const applyList = useCallback((data: { conversations: Conversation[]; aiEnabled?: boolean; transfers?: Transfers }) => {
      setConversations(data.conversations);
      if (typeof data.aiEnabled === "boolean") setAiOn(data.aiEnabled);
      if (data.transfers) {
        const next = data.transfers;
        // Pedido novo para mim: aviso também no computador (se a aba estiver escondida).
        if (document.hidden) {
          const fresh = next.incoming.filter((transfer) => !seenTransfers.current.has(transfer.id));
          const byId = new Map(data.conversations.map((conversation) => [conversation.id, conversation]));
          notifyDesktop(
            fresh.flatMap((transfer) => {
              const conversation = byId.get(transfer.conversationId);
              return conversation ? [{ conversation, title: `${transfer.fromStaffName} quer transferir ${transfer.contactName} para você` }] : [];
            }),
            openFromAlert,
          );
        }
        for (const transfer of next.incoming) seenTransfers.current.add(transfer.id);
        setTransfers(next);
      }
      setError(null);
      setLoaded(true);

      // Aviso para a equipe toda: cliente mandou mensagem nova (fora da conversa aberta na tela). Com a IA, não conta não lida.
      const previousUnread = unreadById.current;
      unreadById.current = new Map(data.conversations.map((conversation) => [conversation.id, conversation.unread]));
      if (previousUnread) {
        const withNews = data.conversations.filter(
          (conversation) => conversation.unread > (previousUnread.get(conversation.id) ?? 0) && (document.hidden || selectedRef.current !== conversation.id),
        );
        if (withNews.length) {
          notifyDesktop(withNews.map((conversation) => ({ conversation, title: `${displayName(conversation)} mandou mensagem` })), openFromAlert);
        }
      }
  }, [openFromAlert]);



  const refresh = useCallback(
    () =>
      api<{ conversations: Conversation[]; aiEnabled: boolean; transfers: Transfers }>("/api/atendimento/conversas")
        .then(applyList)
        .catch((loadError: unknown) => setError(loadError instanceof Error ? loadError.message : "Erro ao carregar as conversas.")),
    [applyList],
  );

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), 3000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  useEffect(() => {
    api<{ quickReplies: QuickReply[] }>("/api/atendimento/respostas")
      .then((data) => setQuickReplies(data.quickReplies))
      .catch(() => undefined);
  }, []);

  // Título da aba com quantas conversas têm mensagem não lida (como o WhatsApp Web).
  const unreadCount = conversations.filter((conversation) => conversation.unread > 0).length;
  useEffect(() => {
    document.title = `${unreadCount ? `(${unreadCount}) ` : ""}Atendimento | Equipe Fare Foto`;
  }, [unreadCount]);

  const onConversationChanged = useCallback((updated: Conversation) => {
    // Mudança feita aqui (ex.: "marcar como não lida") não é mensagem nova: não toca aviso.
    unreadById.current?.set(updated.id, updated.unread);
    setConversations((list) => list.map((conversation) => (conversation.id === updated.id ? updated : conversation)));
  }, []);
  const openReplies = useCallback(() => setEditingReplies(true), []);
  const closeReplies = useCallback(() => setEditingReplies(false), []);

  function changeView(next: View) {
    setView(next);
    const url = new URL(window.location.href);
    if (next === "quadro") url.searchParams.set("visao", "quadro");
    else url.searchParams.delete("visao");
    window.history.replaceState(null, "", url.pathname + url.search);
  }

  function open(id: string) {
    setSelectedId(id);
    changeView("conversas");
  }

  async function move(conversation: Conversation, target: ConversationStatus): Promise<void> {
    setBusyIds((ids) => new Set(ids).add(conversation.id));
    setConversations((list) => list.map((entry) => (entry.id === conversation.id ? { ...entry, status: target } : entry)));
    try {
      const data = await api<{ conversation: Conversation }>(`/api/atendimento/conversas/${conversation.id}`, { method: "PATCH", body: { action: "mover", status: target } });
      onConversationChanged(data.conversation);
    } catch (moveError) {
      setError(moveError instanceof Error ? moveError.message : "Erro inesperado.");
      await refresh();
    } finally {
      setBusyIds((ids) => {
        const next = new Set(ids);
        next.delete(conversation.id);
        return next;
      });
    }
  }

  async function enableAlerts() {
    if (typeof Notification === "undefined") return;
    const permission = await Notification.requestPermission();
    setAskedPermission(permission);
  }

  return (
    <AiEnabledContext.Provider value={aiOn}>
    <div className={`kb-page container-shell at-page${view === "conversas" ? " at-page-inbox" : ""}`}>
      <div className="kb-toolbar at-toolbar">
        <h1 className="at-title">Atendimento</h1>
        <div aria-label="Visualização" className="kb-tabs" role="tablist">
          <button aria-selected={view === "conversas"} className={view === "conversas" ? "active" : undefined} onClick={() => changeView("conversas")} role="tab" type="button">
            <MessagesSquare aria-hidden="true" size={16} /> Conversas
            {unreadCount ? <span className="at-filter-count is-alert">{unreadCount}</span> : null}
          </button>
          <button aria-selected={view === "quadro"} className={view === "quadro" ? "active" : undefined} onClick={() => changeView("quadro")} role="tab" type="button">
            <LayoutGrid aria-hidden="true" size={16} /> Quadro
          </button>
        </div>
        <div className="kb-new-actions">
          <label className="kb-search">
            <Search aria-hidden="true" size={16} />
            <input aria-label="Pesquisar conversas" onChange={(event) => setSearch(event.target.value)} placeholder="Nome, telefone, etiqueta ou texto das mensagens" type="search" value={search} />
          </label>
          {alerts !== "granted" && alerts !== "unsupported" ? (
            <button className="at-btn at-toolbar-btn" onClick={() => void enableAlerts()} title="Avisar no computador quando um cliente mandar mensagem" type="button">
              {alerts === "denied" ? <BellOff aria-hidden="true" size={16} /> : <Bell aria-hidden="true" size={16} />}
              {alerts === "denied" ? "Avisos bloqueados" : "Ativar avisos"}
            </button>
          ) : null}
          <button className="kb-new-quote" onClick={() => setStarting(true)} type="button">
            <MessageSquarePlus aria-hidden="true" size={16} /> Nova conversa
          </button>
          <button
            aria-pressed={aiOn}
            className={`at-btn at-toolbar-btn at-ai-toggle${aiOn ? " is-on" : ""}`}
            disabled={aiBusy || me.role !== "admin"}
            onClick={() => void toggleAi()}
            title={me.role === "admin" ? (aiOn ? "A IA responde os clientes. Clique para desligar." : "Só vendedores respondem. Clique para ligar a IA.") : "Só administradores ligam ou desligam a IA."}
            type="button"
          >
            {aiOn ? <Bot aria-hidden="true" size={16} /> : <BotOff aria-hidden="true" size={16} />} IA {aiOn ? "ligada" : "desligada"}
          </button>
          <button className="at-btn at-toolbar-btn" onClick={() => setEditingReplies(true)} type="button">
            <Zap aria-hidden="true" size={16} /> Mensagens rápidas
          </button>
          <button
            className="at-btn at-toolbar-btn"
            disabled={me.role !== "admin"}
            onClick={() => setPostingStatus(true)}
            title={me.role === "admin" ? "Postar texto, foto ou vídeo no Status do WhatsApp da loja" : "Só administradores postam Status."}
            type="button"
          >
            <CircleDashed aria-hidden="true" size={16} /> Status
          </button>
        </div>
      </div>

      {notice ? (
        <p className="at-muted" role="status">
          {notice}{" "}
          <button className="at-btn" onClick={() => setNotice(null)} type="button">OK</button>
        </p>
      ) : null}

      {error ? (
        <div className="backoffice-error" role="alert">
          <TriangleAlert aria-hidden="true" size={18} />
          <span>{error}</span>
        </div>
      ) : null}

      {!loaded ? (
        <p className="at-muted at-center">Carregando conversas…</p>
      ) : view === "conversas" ? (
        <ConversationView
          conversations={conversations}
          me={me}
          onConversationChanged={onConversationChanged}
          onOpenQuickReplies={openReplies}
          onSelect={setSelectedId}
          quickReplies={quickReplies}
          search={search}
          selectedId={selectedId}
        />
      ) : (
        <ConversationsKanban
          busyIds={busyIds}
          conversations={conversations.filter((conversation) => matchesQuery(conversation, search))}
          onMove={(conversation, target) => void move(conversation, target)}
          onOpen={open}
        />
      )}

      <TransferPrompt
        onAnswered={(transfer, accepted) => {
          if (accepted) open(transfer.conversationId);
          void refresh();
        }}
        transfers={transfers}
      />
      {starting ? <NewConversationDialog initial={contact} onClose={closeStart} onStarted={onStarted} /> : null}
      {postingStatus ? <StatusDialog onClose={closeStatus} onPosted={onStatusPosted} /> : null}
      {editingReplies ? <QuickRepliesDialog onChanged={setQuickReplies} onClose={closeReplies} quickReplies={quickReplies} /> : null}
    </div>
    </AiEnabledContext.Provider>
  );
}
