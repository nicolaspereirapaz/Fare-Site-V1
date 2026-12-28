import { validateInteractive } from './interactive';
import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import type { DatabaseSync } from "node:sqlite";
import { mediaPath, removeMedia } from "@/lib/atendimento/media";
import {
  AtendimentoError,
  openForStaff,
  type StaffActor,
  addMessage,
  createConversation,
  findWhatsAppConversation,
  gapMessageReceived,
  getConversation,
  externalIdOf,
  getMessage,
  clearMessage,
  listContactMedia,
  markRevoked,
  setMessageText,
  mediaFileOf,
  messageByExternalId,
  oldestWhatsAppConversation,
  phoneDigits,
  phoneReplied,
  setDelivery,
  setReaction,
  updateConversationProfile,
} from "@/lib/atendimento/repository";
import { recordCustomerMessage } from "@/lib/atendimento/service";
import { linkConversationCustomer } from "@/lib/atendimento/customer";
import { isGroupChat, isInternal, PIX_CARD_TEXT, STORE_PIX, type Conversation, type MediaKind, type Message } from "@/lib/atendimento/types";

/**
 * Ligação com o WhatsApp pela ponte Baileys (modo painel).
 *   Entrada: a ponte manda cada mensagem do cliente para POST /api/atendimento/whatsapp/entrada.
 *   Saída:   o site manda respostas da IA e dos vendedores para POST {ponte}/fare/painel/enviar.
 * As duas pontas usam o mesmo token (FARE_PONTE_TOKEN). Sem FARE_PONTE_URL, nada é enviado.
 */
export type BridgeConfig = { url: string; token: string };

export function bridgeConfig(env: Record<string, string | undefined> = process.env): BridgeConfig | null {
  const url = env.FARE_PONTE_URL?.trim().replace(/\/$/, "");
  const token = env.FARE_PONTE_TOKEN?.trim();
  return url && token ? { url, token } : null;
}

/** Comparação em tempo constante do token recebido. */
export function tokenMatches(received: string | null, expected: string | undefined) {
  if (!received || !expected || received.length !== expected.length) return false;
  let diff = 0;
  for (let index = 0; index < expected.length; index += 1) diff |= received.charCodeAt(index) ^ expected.charCodeAt(index);
  return diff === 0;
}

export type InboundWhatsApp = {
  interactive?: import('./interactive').InteractiveMenu;
  /** Id da mensagem no WhatsApp: a mesma mensagem nunca entra duas vezes. */
  externalId: string;
  /** Destino na ponte (…@s.whatsapp.net ou …@lid; grupo: …@g.us). */
  chatId: string;
  /** Telefone com DDI, só dígitos (no grupo: de quem mandou, pode faltar). */
  phone: string;
  /** Nome do perfil do WhatsApp (pushName), quando houver. */
  pushName?: string;
  /** Grupo: nome do grupo (vira o nome da conversa). */
  groupName?: string;
  text: string;
  /** Mensagem digitada no celular da loja (app do WhatsApp Business), não pelo cliente. */
  fromPhone: boolean;
  /** Foto/arquivo já gravado no disco (ver media.ts). Com mídia, o texto (legenda) pode ser vazio. */
  media?: StoredMediaRef;
  /** Id no WhatsApp da mensagem que o cliente citou ao responder. */
  quotedId?: string;
  /** Status da loja que o cliente respondeu (a ponte manda antes da resposta, para ela citá-lo). Só com fromPhone. */
  storeStatus?: boolean;
  /** Histórico antigo pedido ao celular (historico: true): data original da mensagem, em ISO. */
  sentAt?: string;
  /** Mensagem que chegou com a ponte desconectada (historico + lacuna: true): vai para a conversa atual, como não lida. */
  gap?: boolean;
};

export type StoredMediaRef = { file: string; kind: MediaKind; mime: string; name: string; size: number; hasThumb: boolean };

/** Nome mostrado no painel para respostas digitadas no celular (o WhatsApp não diz quem digitou). */
export const PHONE_AUTHOR = "Celular";
/** Nome no painel do Status da loja que o cliente respondeu. */
export const STORE_STATUS_AUTHOR = "Status da loja";

export function parseInbound(body: Record<string, unknown>, media?: StoredMediaRef): InboundWhatsApp {
  const str = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");
  const interactive = validateInteractive(body.interactive);
  if (body.interactive !== undefined && (!interactive || interactive.messageId !== body.externalId || interactive.chatId !== body.chatId || body.fromPhone === true || body.fromMe === true)) throw new AtendimentoError('INVALID_REQUEST', 'Menu inválido.');
  const inbound = {
    interactive: body.historico === true ? undefined : interactive ?? undefined,
    externalId: str(body.externalId, 200),
    chatId: str(body.chatId, 120),
    phone: phoneDigits(str(body.phone, 30)),
    pushName: str(body.pushName, 80),
    groupName: str(body.groupName, 80) || undefined,
    text: str(body.text, 4000),
    fromPhone: body.fromPhone === true,
    media,
    quotedId: str(body.quotedId, 200) || undefined,
    storeStatus: body.storeStatus === true && body.fromPhone === true ? true : undefined,
    sentAt: body.historico === true ? historyDate(body.sentAt) : undefined,
    gap: body.historico === true && body.lacuna === true ? true : undefined,
  };
  if (body.historico === true && !inbound.sentAt) throw new AtendimentoError("INVALID_REQUEST", "Mensagem do histórico sem data.");
  const group = isGroupChat(inbound.chatId);
  // Histórico antigo é por contato: grupo cairia na conversa particular de quem mandou.
  if (group && body.historico === true) throw new AtendimentoError("INVALID_REQUEST", "Histórico de grupo não entra.");
  if (!inbound.externalId || !/@(s\.whatsapp\.net|lid|g\.us)$/.test(inbound.chatId) || (!group && !/^\d{10,15}$/.test(inbound.phone)) || (!inbound.text && !media && !inbound.interactive)) {
    throw new AtendimentoError("INVALID_REQUEST", "Mensagem do WhatsApp inválida.");
  }
  return inbound;
}

/** Data do histórico: ISO válida, de 2009 (início do WhatsApp) até agora. */
function historyDate(value: unknown) {
  const time = typeof value === "string" ? Date.parse(value) : NaN;
  return time >= Date.UTC(2009, 0, 1) && time <= Date.now() + 60_000 ? new Date(time).toISOString() : undefined;
}

/**
 * Mensagem antiga do WhatsApp (histórico pedido ao celular): entra com a data original na primeira conversa
 * do contato, sem IA, sem "não lidas" e sem mudar o status. Contato que não está no painel fica de fora.
 */
export function importWhatsAppHistory(db: DatabaseSync, inbound: InboundWhatsApp): { conversationId: string | null; duplicate: boolean } {
  if (!inbound.sentAt) throw new AtendimentoError("INVALID_REQUEST", "Mensagem do histórico sem data.");
  const existing = messageByExternalId(db, inbound.externalId);
  if (existing) return { conversationId: existing.conversationId, duplicate: true };
  // Queda da ponte: a conversa atual (contato novo ganha uma), porque ninguém viu nem respondeu essas mensagens.
  const conversation = inbound.gap ? ensureWhatsAppConversation(db, inbound.chatId, inbound.phone) : oldestWhatsAppConversation(db, inbound.chatId, inbound.phone);
  if (!conversation) return { conversationId: null, duplicate: false };
  if (inbound.gap && !inbound.fromPhone && !conversation.contactName && inbound.pushName) updateConversationProfile(db, conversation.id, { contactName: inbound.pushName });
  const message = addMessage(db, {
    conversationId: conversation.id,
    author: inbound.fromPhone ? "vendedor" : "cliente",
    authorName: inbound.fromPhone ? PHONE_AUTHOR : conversation.contactName || (inbound.gap ? inbound.pushName : ""),
    body: inbound.text,
    externalId: inbound.externalId,
    delivery: inbound.fromPhone ? "enviada" : undefined,
    media: inbound.media,
    replyToId: inbound.quotedId ? (messageByExternalId(db, inbound.quotedId)?.id ?? null) : null,
    historyAt: inbound.sentAt,
  });
  if (inbound.gap && !inbound.fromPhone) gapMessageReceived(db, conversation.id, message);
  return { conversationId: conversation.id, duplicate: false };
}

/**
 * Conversa do contato no WhatsApp (cria se for a primeira mensagem).
 * Grupo: a conversa é do grupo (o "telefone" vira o número do grupo), nunca a particular de quem mandou.
 */
export function ensureWhatsAppConversation(db: DatabaseSync, chatId: string, phone: string) {
  const key = isGroupChat(chatId) ? phoneDigits(chatId) : phone;
  return findWhatsAppConversation(db, chatId, key) ?? createConversation(db, { channel: "whatsapp", phone: key, waChatId: chatId });
}

/**
 * Grava a mensagem vinda do WhatsApp. Repetida (mesmo id, inclusive o eco do que o painel enviou)? Ignora.
 * Do cliente: a IA pode responder. Do celular da loja: entra como resposta "Celular" e a IA para.
 */
export function receiveWhatsAppMessage(db: DatabaseSync, inbound: InboundWhatsApp): { conversationId: string; duplicate: boolean; fromPhone: boolean } {
  const existing = messageByExternalId(db, inbound.externalId);
  if (existing) return { conversationId: existing.conversationId, duplicate: true, fromPhone: inbound.fromPhone };
  const group = isGroupChat(inbound.chatId);
  const conversation = ensureWhatsAppConversation(db, inbound.chatId, inbound.phone);
  // Grupo: a conversa leva o nome do grupo (e acompanha se ele mudar).
  const groupName = inbound.groupName || conversation.contactName || "Grupo do WhatsApp";
  if (group && conversation.contactName !== groupName) updateConversationProfile(db, conversation.id, { contactName: groupName });
  const replyToId = inbound.quotedId ? (messageByExternalId(db, inbound.quotedId)?.id ?? null) : null;
  if (inbound.fromPhone) {
    addMessage(db, {
      conversationId: conversation.id,
      author: "vendedor",
      authorName: inbound.storeStatus ? STORE_STATUS_AUTHOR : PHONE_AUTHOR,
      body: inbound.text,
      externalId: inbound.externalId,
      delivery: "enviada",
      media: inbound.media,
      replyToId,
    });
    // Status respondido não é resposta da equipe: a IA continua.
    if (!inbound.storeStatus) phoneReplied(db, conversation.id);
    return { conversationId: conversation.id, duplicate: false, fromPhone: true };
  }
  if (!group) {
    // Nome do perfil do WhatsApp só como sugestão inicial; a IA confirma perguntando "Qual o seu nome?".
    if (!conversation.contactName && inbound.pushName) updateConversationProfile(db, conversation.id, { contactName: inbound.pushName });
    // Cadastro do site: liga ao que já existe com esse WhatsApp (não cria).
    linkConversationCustomer(db, conversation.id, inbound.pushName);
  }
  // Grupo: cada mensagem com o nome (ou número) de quem mandou.
  const authorName = group ? inbound.pushName || inbound.phone || "Participante" : undefined;
  const message = recordCustomerMessage(db, conversation.id, inbound.text || (inbound.interactive ? inbound.interactive.body || inbound.interactive.title || "Menu WhatsApp" : ""), inbound.media, authorName);
  db.prepare("UPDATE atd_messages SET external_id = ?, reply_to_id = ? WHERE id = ?").run(inbound.externalId, replyToId, message.id);
  if (inbound.interactive) db.prepare("UPDATE atd_messages SET interactive=? WHERE id=?").run(JSON.stringify(inbound.interactive), message.id);
  return { conversationId: conversation.id, duplicate: false, fromPhone: false };
}

/** Um emoji (com variações e junções, ex.: 👍🏽, ❤️, 👨‍👩‍👧) ou vazio para tirar a reação. */
export const isReactionEmoji = (value: unknown): value is string =>
  typeof value === "string" && (value === "" || (value.length <= 32 && /^[\p{Extended_Pictographic}\p{Emoji_Component}‍️⃣]+$/u.test(value) && /\p{Extended_Pictographic}|⃣|\p{Regional_Indicator}/u.test(value)));

/**
 * Reação vinda do WhatsApp (do cliente ou do celular da loja) numa mensagem que o painel conhece.
 * Mensagem que não está no painel: ignora.
 */
export function receiveWhatsAppReaction(db: DatabaseSync, body: Record<string, unknown>): { applied: boolean } {
  const reaction = body.reaction && typeof body.reaction === "object" ? (body.reaction as Record<string, unknown>) : {};
  const targetId = typeof reaction.id === "string" ? reaction.id.trim().slice(0, 200) : "";
  if (!targetId || !isReactionEmoji(reaction.emoji)) throw new AtendimentoError("INVALID_REQUEST", "Reação do WhatsApp inválida.");
  const message = messageByExternalId(db, targetId);
  if (!message) return { applied: false };
  const name = (key: string) => (typeof body[key] === "string" ? String(body[key]).trim().slice(0, 80) : "");
  const who = body.fromPhone === true ? "loja" : isGroupChat(name("chatId")) ? name("pushName") || name("phone") || "Participante" : "cliente";
  setReaction(db, message.id, who, reaction.emoji);
  return { applied: true };
}

/**
 * Cliente apagou uma mensagem no WhatsApp ("apagar para todos"): o painel marca a mensagem (a mídia fica, para a equipe
 * ver o que NÃO imprimir) e, se era foto/arquivo, avisa na conversa com o número da lista de mídias.
 * Só mensagem do próprio cliente; o resto (mensagem desconhecida, da loja, aviso repetido) é ignorado.
 */
export function receiveWhatsAppRevoke(db: DatabaseSync, body: Record<string, unknown>): { applied: boolean } {
  const targetId = typeof body.revoked === "string" ? body.revoked.trim().slice(0, 200) : "";
  if (!targetId) throw new AtendimentoError("INVALID_REQUEST", "Mensagem apagada inválida.");
  const message = messageByExternalId(db, targetId);
  if (!message || message.author !== "cliente" || body.fromPhone === true || !markRevoked(db, message.id)) return { applied: false };
  if (message.media) {
    const number = listContactMedia(db, message.conversationId).findIndex((item) => item.id === message.id) + 1;
    const what = message.media.kind === "imagem" ? "a foto" : message.media.kind === "video" ? "o vídeo" : "o arquivo";
    addMessage(db, { conversationId: message.conversationId, author: "sistema", body: `O cliente apagou ${what}${number ? ` nº ${number}` : ""} no WhatsApp: não imprimir.` });
  }
  return { applied: true };
}

/** Reação da loja (painel) numa mensagem; na conversa do WhatsApp vai pela ponte antes de gravar. Emoji vazio tira. */
export async function reactToMessage(
  db: DatabaseSync,
  conversationId: string,
  messageId: string,
  emoji: unknown,
  config = bridgeConfig(),
  fetcher: typeof fetch = fetch,
): Promise<Message> {
  const message = getMessage(db, messageId);
  if (!message || message.conversationId !== conversationId || isInternal(message.author)) throw new AtendimentoError("INVALID_REQUEST", "Mensagem não encontrada.");
  if (!isReactionEmoji(emoji)) throw new AtendimentoError("INVALID_REQUEST", "Reação inválida.");
  const conversation = getConversation(db, conversationId);
  if (conversation.channel === "whatsapp") {
    const externalId = externalIdOf(db, messageId);
    if (!config) throw new AtendimentoError("INVALID_REQUEST", "WhatsApp não configurado neste site.");
    if (!conversation.waChatId || !externalId) throw new AtendimentoError("INVALID_REQUEST", "Essa mensagem não chegou ao WhatsApp: não dá para reagir.");
    let response: Response;
    try {
      response = await fetcher(`${config.url}/fare/painel/reagir`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-fare-token": config.token },
        body: JSON.stringify({ chatId: conversation.waChatId, messageId: externalId, fromMe: message.author !== "cliente", emoji }),
        signal: AbortSignal.timeout(30_000),
      });
    } catch {
      throw new AtendimentoError("INVALID_REQUEST", "Não consegui falar com o WhatsApp da loja agora. Tente de novo em instantes.");
    }
    if (!response.ok) {
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      throw new AtendimentoError("INVALID_REQUEST", response.status === 404 ? "A ponte do WhatsApp ainda não sabe reagir (precisa atualizar)." : `Não foi possível reagir no WhatsApp: ${data.error || response.status}`);
    }
  }
  setReaction(db, messageId, "loja", emoji);
  return getMessage(db, messageId)!;
}

/** Limites do WhatsApp: editar até 15 min depois de enviar; "apagar para todos" até ~2 dias (usamos 48 h). */
export const EDIT_WINDOW_MS = 15 * 60_000;
export const DELETE_WINDOW_MS = 48 * 3_600_000;

/**
 * Editar (só texto) ou apagar uma mensagem da loja (IA, vendedor, celular) ou uma nota interna.
 * Já entregue no WhatsApp: a ponte edita / apaga para todos antes de gravar. Não entregue (falhou): só no painel.
 */
export async function changeMessage(
  db: DatabaseSync,
  conversationId: string,
  messageId: string,
  change: { text: string } | { remove: true },
  config = bridgeConfig(),
  fetcher: typeof fetch = fetch,
  now = Date.now(),
): Promise<Message> {
  const message = getMessage(db, messageId);
  if (!message || message.conversationId !== conversationId || message.deletedAt || !["ia", "vendedor", "nota"].includes(message.author)) {
    throw new AtendimentoError("INVALID_REQUEST", "Só dá para editar ou apagar mensagens da loja.");
  }
  const edit = "text" in change ? change.text.trim() : null;
  if (edit !== null) {
    if (message.media || message.interactive || message.body === PIX_CARD_TEXT || !message.body) throw new AtendimentoError("INVALID_REQUEST", "Só dá para editar mensagens de texto.");
    if (!edit) throw new AtendimentoError("INVALID_REQUEST", "Mensagem vazia: use Apagar.");
    if (edit.length > 4000) throw new AtendimentoError("INVALID_REQUEST", "Mensagem longa demais.");
  }
  // Assinatura ("*Ana:*" + quebra de linha) continua igual na edição.
  const prefix = message.deliveredText.endsWith(message.body) ? message.deliveredText.slice(0, message.deliveredText.length - message.body.length) : "";
  const conversation = getConversation(db, conversationId);
  if (conversation.channel === "whatsapp" && message.author !== "nota" && message.delivery !== "falhou") {
    if (message.delivery === "pendente") throw new AtendimentoError("INVALID_REQUEST", "Mensagem ainda sendo enviada: espere um instante.");
    const externalId = externalIdOf(db, messageId);
    if (!config) throw new AtendimentoError("INVALID_REQUEST", "WhatsApp não configurado neste site.");
    if (!conversation.waChatId || !externalId) throw new AtendimentoError("INVALID_REQUEST", "Essa mensagem não chegou ao WhatsApp: não dá para mudar lá.");
    const age = now - Date.parse(message.createdAt);
    if (edit !== null && age > EDIT_WINDOW_MS) throw new AtendimentoError("INVALID_REQUEST", "O WhatsApp só deixa editar até 15 minutos depois de enviar.");
    if (edit === null && age > DELETE_WINDOW_MS) throw new AtendimentoError("INVALID_REQUEST", "O WhatsApp só deixa apagar para todos até 2 dias depois de enviar.");
    // Mensagem longa saiu em pedaços: a ponte só guarda o id do último.
    if ((prefix + (edit ?? message.body)).length > 4096 || message.deliveredText.length > 4096) throw new AtendimentoError("INVALID_REQUEST", "Mensagem longa demais para editar ou apagar pelo painel: faça pelo celular.");
    let response: Response;
    try {
      response = await fetcher(`${config.url}/fare/painel/${edit === null ? "apagar" : "editar"}`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-fare-token": config.token },
        body: JSON.stringify({ chatId: conversation.waChatId, messageId: externalId, ...(edit === null ? {} : { text: prefix + edit }) }),
        signal: AbortSignal.timeout(30_000),
      });
    } catch {
      throw new AtendimentoError("INVALID_REQUEST", "Não consegui falar com o WhatsApp da loja agora. Tente de novo em instantes.");
    }
    if (!response.ok) {
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      throw new AtendimentoError("INVALID_REQUEST", response.status === 404 ? "A ponte do WhatsApp ainda não sabe editar/apagar (precisa atualizar)." : `Não foi possível no WhatsApp: ${data.error || response.status}`);
    }
  }
  if (edit !== null) setMessageText(db, message, edit, prefix + edit);
  else await removeMedia(clearMessage(db, message)).catch(() => undefined);
  return getMessage(db, messageId)!;
}

/** Status (story) da loja: texto com fundo colorido, ou foto/vídeo com legenda. */
export type WhatsAppStatus = { kind: "texto"; text: string; color: string } | { kind: "imagem" | "video"; mime: string; text: string; file: Uint8Array<ArrayBuffer> };

/** O WhatsApp aceita até ~700 letras no Status; vídeo de Status é curto (64 MB já sobra). */
export const STATUS_TEXT_MAX = 700;
export const STATUS_FILE_MAX = 64 * 1024 * 1024;

/** Posta um Status no WhatsApp da loja pela ponte. Devolve para quantos contatos foi. */
export async function postWhatsAppStatus(status: WhatsAppStatus, config = bridgeConfig(), fetcher: typeof fetch = fetch): Promise<{ contatos: number }> {
  const text = status.text.trim();
  if (status.kind === "texto" && !text) throw new AtendimentoError("INVALID_REQUEST", "Escreva o texto do Status.");
  if (text.length > STATUS_TEXT_MAX) throw new AtendimentoError("INVALID_REQUEST", `Texto longo demais (até ${STATUS_TEXT_MAX} letras).`);
  if (status.kind !== "texto") {
    if (!status.mime.startsWith(status.kind === "imagem" ? "image/" : "video/")) throw new AtendimentoError("INVALID_REQUEST", "Status aceita só foto ou vídeo.");
    if (!status.file.length || status.file.length > STATUS_FILE_MAX) throw new AtendimentoError("INVALID_REQUEST", "Arquivo vazio ou grande demais (até 64 MB).");
  }
  if (!config) throw new AtendimentoError("INVALID_REQUEST", "WhatsApp não configurado neste site.");
  let response: Response;
  try {
    response = await fetcher(`${config.url}/fare/painel/status`, {
      method: "POST",
      headers: {
        "content-type": status.kind === "texto" ? "application/octet-stream" : status.mime,
        "x-fare-token": config.token,
        "x-kind": status.kind,
        "x-mime": status.kind === "texto" ? "" : status.mime,
        "x-text": encodeURIComponent(text),
        ...(status.kind === "texto" && /^#[0-9a-f]{6}$/i.test(status.color) ? { "x-color": status.color } : {}),
      },
      body: status.kind === "texto" ? new Uint8Array() : status.file,
      // A ponte consulta os aparelhos de todos os contatos antes de postar: pode demorar.
      signal: AbortSignal.timeout(320_000),
    });
  } catch {
    throw new AtendimentoError("INVALID_REQUEST", "Não consegui falar com o WhatsApp da loja agora. Tente de novo em instantes.");
  }
  const data = (await response.json().catch(() => ({}))) as { error?: string; contatos?: number };
  if (!response.ok) {
    throw new AtendimentoError("INVALID_REQUEST", response.status === 404 ? "A ponte do WhatsApp ainda não sabe postar Status (precisa atualizar)." : `Não foi possível postar o Status: ${data.error || response.status}`);
  }
  return { contatos: data.contatos ?? 0 };
}

/** Número digitado pela equipe -> só dígitos com o 55 do Brasil ("(11) 98888-7777" -> "5511988887777"). */
export function normalizeOutboundPhone(value: string) {
  const digits = value.replace(/\D/g, "").replace(/^0+/, "");
  const full = digits.length === 10 || digits.length === 11 ? `55${digits}` : digits;
  if (full.length < 12 || full.length > 15) throw new AtendimentoError("INVALID_REQUEST", "Número inválido. Use DDD + número (ex.: 11 98888-7777).");
  return full;
}

/**
 * "Nova conversa": a equipe chama um número que ainda não escreveu.
 * A ponte confere se o número tem WhatsApp e libera o envio; a conversa já abre assumida por quem chamou.
 */
export async function startWhatsAppConversation(
  db: DatabaseSync,
  staff: StaffActor,
  input: { phone: string; name?: string },
  fetcher: typeof fetch = fetch,
): Promise<Conversation> {
  const conversation = await whatsAppConversationFor(db, normalizeOutboundPhone(input.phone), fetcher);
  const name = (input.name ?? "").trim().slice(0, 80);
  if (name && !conversation.contactName) updateConversationProfile(db, conversation.id, { contactName: name });
  openForStaff(db, conversation.id, staff);
  return linkConversationCustomer(db, conversation.id, name, true);
}

/** Conversa do WhatsApp com o número (já normalizado): a ponte confere se tem WhatsApp e dá o destino. */
export async function whatsAppConversationFor(db: DatabaseSync, phone: string, fetcher: typeof fetch = fetch): Promise<Conversation> {
  const bridge = bridgeConfig();
  if (!bridge) throw new AtendimentoError("INVALID_REQUEST", "WhatsApp não configurado neste site.");
  let response: Response;
  try {
    response = await fetcher(`${bridge.url}/fare/painel/numero`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-fare-token": bridge.token },
      body: JSON.stringify({ phone }),
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    throw new AtendimentoError("INVALID_REQUEST", "Não consegui falar com o WhatsApp da loja agora. Tente de novo em instantes.");
  }
  if (response.status === 404) throw new AtendimentoError("INVALID_REQUEST", "Esse número não tem WhatsApp.");
  if (!response.ok) throw new AtendimentoError("INVALID_REQUEST", "O WhatsApp da loja não está conectado.");
  const found = (await response.json()) as { chatId?: string; phone?: string };
  if (!found.chatId) throw new AtendimentoError("INVALID_REQUEST", "Esse número não tem WhatsApp.");
  return ensureWhatsAppConversation(db, found.chatId, found.phone || phone);
}

/** Citação para o WhatsApp: id da mensagem citada, se foi nossa e o texto (a ponte monta a resposta "citando"). */
function quoteFor(db: DatabaseSync, message: Message) {
  if (!message.replyToId) return null;
  const quoted = getMessage(db, message.replyToId);
  const id = quoted && externalIdOf(db, quoted.id);
  if (!quoted || !id) return null;
  return { id, fromMe: quoted.author !== "cliente", text: (quoted.deliveredText || quoted.body || (quoted.media ? `[${quoted.media.kind}]` : "")).slice(0, 300) };
}

/**
 * Manda ao cliente as mensagens da IA/vendedor de uma conversa do WhatsApp.
 * Marca cada uma como enviada ou falhou (o painel mostra e deixa reenviar).
 */
/** Prazo do envio de foto/arquivo: 3 min + 1 s por MB (1 GB ≈ 20 min, mesmo com upload lento). Igual ao da ponte. */
export const mediaSendTimeoutMs = (bytes: number) => 180_000 + Math.ceil(bytes / (1024 * 1024)) * 1000;

export async function deliverToWhatsApp(db: DatabaseSync, messages: Message[], config = bridgeConfig(), fetcher: typeof fetch = fetch) {
  for (const message of messages) {
    if (message.author !== "ia" && message.author !== "vendedor") continue;
    const conversation = getConversation(db, message.conversationId);
    if (conversation.channel !== "whatsapp") continue;
    const current = getMessage(db, message.id);
    if (!current || current.delivery === "enviada") continue;
    if (!config) {
      setDelivery(db, message.id, "falhou", { error: "Ponte do WhatsApp não configurada." });
      continue;
    }
    if (!conversation.waChatId) {
      setDelivery(db, message.id, "falhou", { error: "Conversa sem destino no WhatsApp." });
      continue;
    }
    setDelivery(db, message.id, "pendente");
    try {
      const stored = current.media ? mediaFileOf(db, current.id) : null;
      const quote = quoteFor(db, current);
      const sendJson = (route: string, payload: object) =>
        fetcher(`${config.url}/fare/painel/${route}`, {
          method: "POST",
          headers: { "content-type": "application/json", "x-fare-token": config.token },
          body: JSON.stringify({ chatId: conversation.waChatId, ...payload }),
          signal: AbortSignal.timeout(30_000),
        });
      const isPix = !stored && current.body === PIX_CARD_TEXT;
      let response = isPix ? await sendJson("enviar-pix", STORE_PIX) : null;
      // Ponte sem o cartão do Pix (404): manda a chave em texto, para o cliente copiar.
      if (response?.status === 404) response = await sendJson("enviar", { text: STORE_PIX.key, ref: message.id });
      response ??= stored
        ? // Foto/arquivo: corpo bruto + dados nos cabeçalhos (codificados: cabeçalho HTTP só aceita ASCII).
          await fetcher(`${config.url}/fare/painel/enviar-midia`, {
            method: "POST",
            headers: {
              "content-type": "application/octet-stream",
              "x-fare-token": config.token,
              "x-chat-id": conversation.waChatId,
              "x-kind": current.media!.kind,
              "x-mime": current.media!.mime,
              "x-file-name": encodeURIComponent(current.media!.name),
              "x-caption": encodeURIComponent(current.deliveredText),
              ...(quote ? { "x-quote": encodeURIComponent(JSON.stringify(quote)) } : {}),
            },
            // Em stream (arquivo de até 1 GB não passa pela memória); prazo cresce com o tamanho, um pouco além do da ponte.
            body: Readable.toWeb(createReadStream(mediaPath(stored.file))) as ReadableStream<Uint8Array>,
            duplex: "half",
            signal: AbortSignal.timeout(mediaSendTimeoutMs(current.media!.size) + 60_000),
          } as RequestInit)
        : await sendJson("enviar", { text: current.deliveredText, ref: message.id, ...(quote ? { quote } : {}) });
      const data = (await response.json().catch(() => ({}))) as { messageId?: string; error?: string };
      if (!response.ok) throw new Error(data.error || `Ponte respondeu ${response.status}`);
      setDelivery(db, message.id, "enviada", { externalId: data.messageId ?? null });
    } catch (error) {
      setDelivery(db, message.id, "falhou", { error: error instanceof Error ? error.message : "Falha no envio." });
    }
  }
}
