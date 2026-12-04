/**
 * Atendimento (WhatsApp + IA + vendedores).
 * Cada conversa fica em UMA etapa do quadro; a IA só responde na etapa "ia".
 */
export const CONVERSATION_STATUSES = ["ia", "em_atendimento", "aguardando_orcamento", "aguardando_cliente", "finalizada"] as const;
export type ConversationStatus = (typeof CONVERSATION_STATUSES)[number];

export const CONVERSATION_STATUS_LABELS: Record<ConversationStatus, string> = {
  ia: "IA atendendo",
  em_atendimento: "Em atendimento",
  aguardando_orcamento: "Aguardando orçamento",
  aguardando_cliente: "Aguardando cliente",
  finalizada: "Finalizada",
};

/** Etapas em que a conversa está com a equipe (a IA fica calada; qualquer pessoa responde). */
export const SELLER_STATUSES = ["em_atendimento", "aguardando_orcamento", "aguardando_cliente"] as const satisfies readonly ConversationStatus[];
export const isSellerStatus = (status: ConversationStatus) => (SELLER_STATUSES as readonly string[]).includes(status);

/** Mesmas cores do quadro de pedidos (bolinha, fundo e texto da etiqueta). */
export const CONVERSATION_STATUS_COLORS: Record<ConversationStatus, { dot: string; bg: string; fg: string }> = {
  ia: { dot: "#8b93c4", bg: "#eff0f7", fg: "#1d2447" },
  em_atendimento: { dot: "#167b55", bg: "#e3f3ea", fg: "#0f5a3e" },
  aguardando_orcamento: { dot: "#b7791f", bg: "#fbf0dc", fg: "#7a4f0d" },
  aguardando_cliente: { dot: "#2c3561", bg: "#e9ebf3", fg: "#1d2447" },
  finalizada: { dot: "#8e9196", bg: "#eeeff1", fg: "#3f4248" },
};

export const isConversationStatus = (value: unknown): value is ConversationStatus =>
  typeof value === "string" && (CONVERSATION_STATUSES as readonly string[]).includes(value);

/** simulador = conversa de teste criada no painel; whatsapp = cliente real (etapa futura). */
export type Channel = "simulador" | "whatsapp";

export type Conversation = {
  id: string;
  channel: Channel;
  phone: string;
  /** Conversa do WhatsApp: destino exato na ponte (ex.: 5511...@s.whatsapp.net ou ...@lid). */
  waChatId: string | null;
  contactName: string;
  status: ConversationStatus;
  assignedStaffId: string | null;
  assignedStaffName: string | null;
  /** Resumo que a IA mantém (nome, interesse, pendência). */
  summary: string;
  /** Etiquetas da equipe (ex.: "Urgente", "Pago"). */
  tags: string[];
  /** Motivo do pedido de vendedor (quando a IA passa a conversa). */
  handoffReason: string | null;
  lastMessageAt: string;
  lastMessagePreview: string;
  lastMessageAuthor: AuthorKind | null;
  /** Mensagens do cliente ainda não abertas pela equipe. */
  unread: number;
  /** Quando a IA passou para a equipe (relatório de espera). */
  waitingSince: string | null;
  /** Cadastro do site ligado a esta conversa (ref "conta:…" ou "painel:…") e o nome dele. */
  customerRef: string | null;
  customerName: string | null;
  /** Empresa desse cadastro, lida na hora (busca e "Cliente · Empresa" na lista). */
  customerCompany?: string | null;
  /** Último vendedor que respondeu o cliente (etiqueta azul no Atendimento). */
  lastStaffName?: string | null;
  createdAt: string;
  updatedAt: string;
};

/** Pedido para passar a conversa a outra pessoa da equipe: ela aceita (fica com a conversa) ou recusa (fica com quem pediu). */
export type TransferStatus = "pendente" | "aceita" | "recusada" | "cancelada";
export type Transfer = {
  id: string;
  conversationId: string;
  /** Nome do contato na hora (para o aviso). */
  contactName: string;
  fromStaffId: string;
  fromStaffName: string;
  toStaffId: string;
  toStaffName: string;
  /** Recado de quem transferiu. */
  note: string;
  status: TransferStatus;
  createdAt: string;
  answeredAt: string | null;
};

export type AuthorKind ="cliente" | "ia" | "vendedor" | "sistema" | "nota";

/** Avisos do sistema e notas internas: só a equipe vê; nunca vão ao cliente nem à IA. */
export const isInternal = (author: AuthorKind) => author === "sistema" || author === "nota";

/** Grupo do WhatsApp (destino …@g.us): a IA nunca responde e cada mensagem traz o nome de quem mandou. */
export const isGroupChat = (waChatId: string | null | undefined) => Boolean(waChatId?.endsWith("@g.us"));

/** Etiquetas sugeridas (as já usadas pela equipe também aparecem). */
export const DEFAULT_TAGS = ["Urgente", "Revelação", "Brindes", "Pago", "Retirar", "Orçamento enviado"];

import type { InteractiveMenu, MenuSelection } from './interactive';
export type Message = {
  interactive?: InteractiveMenu | null;
  menuSelection?: MenuSelection | null;
  /** Sequência crescente: o painel pede só o que veio depois do último número que já tem. */
  seq: number;
  id: string;
  conversationId: string;
  author: AuthorKind;
  authorName: string;
  /** Texto escrito (sem assinatura). */
  body: string;
  /** Texto exatamente como o cliente recebe (com assinatura do vendedor, quando houver). */
  deliveredText: string;
  /** Só WhatsApp: "" (não se aplica), pendente, enviada ou falhou. */
  delivery: Delivery;
  deliveryError: string | null;
  media: MessageMedia | null;
  /** Mensagem citada (resposta a uma mensagem específica, como no WhatsApp). */
  replyToId: string | null;
  /** Áudio: texto transcrito e situação ("" = não se aplica). */
  transcript: string;
  transcriptStatus: "" | "pendente" | "ok" | "falhou";
  /** Reações (emoji) por quem reagiu: "loja" = a Fare (painel ou celular), "cliente" = o contato; no grupo, o nome de quem reagiu. */
  reactions?: Record<string, string>;
  /** Editada / apagada pela equipe (data). Apagada: texto e mídia já saíram do banco. */
  editedAt?: string;
  deletedAt?: string;
  /** Apagada pelo cliente no WhatsApp ("apagar para todos"), data. A mídia fica no painel, marcada para não imprimir. */
  revokedAt?: string;
  createdAt: string;
};

/** Reações rápidas do balão (as mesmas do WhatsApp). */
export const QUICK_REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🙏"] as const;

export type Delivery = "" | "pendente" | "enviada" | "falhou";

export type MediaKind = "imagem" | "video" | "audio" | "documento" | "figurinha";

/** Arquivo anexado à mensagem (o arquivo fica no disco; o painel abre por /api/atendimento/midia/<id da mensagem>). */
export type MessageMedia = {
  kind: MediaKind;
  mime: string;
  name: string;
  size: number;
  hasThumb: boolean;
  /** Original apagado pela limpeza automática (fica só a miniatura). */
  pruned?: boolean;
};

/** Pix da loja (chave CNPJ aprovada por Nicolas). */
export const STORE_PIX = { key: "50344377000136", keyType: "CNPJ", name: "Fare Foto" } as const;
/** {pix} na mensagem do vendedor sai à parte, depois do texto: o cartão do Pix com o botão "Copiar chave Pix" do WhatsApp. */
export const PIX_TOKEN = "{pix}";
/** Como o cartão do Pix aparece no painel (e o que a ponte reconhece para mandar o cartão). */
export const PIX_CARD_TEXT = `💠 Pix · chave ${STORE_PIX.keyType} ${STORE_PIX.key} · ${STORE_PIX.name}`;

export type QuickReply = {
  id: string;
  /** Atalho sem a barra: "pix" é usado digitando /pix. */
  shortcut: string;
  title: string;
  body: string;
  /** Anexo enviado junto (ex.: imagem da tabela de preços). */
  media: MessageMedia | null;
  updatedAt: string;
};
