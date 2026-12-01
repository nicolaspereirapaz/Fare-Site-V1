import { customersForPhone, linkConversationCustomer } from "@/lib/atendimento/customer";
import {
  AtendimentoError,
  aiEnabled,
  assumeConversation,
  getConversation,
  getMessage,
  listMessages,
  recentDeliveries,
  recentMenuSelections,
  recentChanges,
  recentReactions,
  recentTranscripts,
  setConversationTags,
  markConversationRead,
  markConversationUnread,
  moveConversation,
  requestTransfer,
  returnToAi,
} from "@/lib/atendimento/repository";
import { activeBrain, atendimentoDb, deliverInBackground, json, readJson, respondInBackground, staffMember, text, withStaff } from "@/lib/atendimento/server";
import { finishAndAskReview, isAiThinking } from "@/lib/atendimento/service";
import { isConversationStatus, isGroupChat } from "@/lib/atendimento/types";
import { changeMessage, reactToMessage } from "@/lib/atendimento/whatsapp";

export const dynamic = "force-dynamic";

type Context = RouteContext<"/api/atendimento/conversas/[id]">;

/** Conversa aberta: mensagens (só as novas, com ?depois=SEQ) e cadastros do site com o mesmo WhatsApp. */
export const GET = withStaff(async (_staff, request, context: Context) => {
  const { id } = await context.params;
  const db = atendimentoDb();
  const withCustomers = new URL(request.url).searchParams.get("clientes") !== "0";
  // Ao abrir, liga ao cadastro que já existe com esse WhatsApp (não cria).
  const conversation = withCustomers ? linkConversationCustomer(db, id) : getConversation(db, id);
  const after = Number(new URL(request.url).searchParams.get("depois") ?? 0) || 0;
  return json({
    conversation,
    messages: listMessages(db, id, after),
    customers: withCustomers ? customersForPhone(db, conversation.phone) : undefined,
    aiThinking: isAiThinking(id),
    aiMode: activeBrain().mode,
    // Status de envio ao WhatsApp das últimas mensagens (muda depois que a mensagem já apareceu).
    deliveries: conversation.channel === "whatsapp" ? recentDeliveries(db, id) : [],
    transcripts: recentTranscripts(db, id),
    reactions: recentReactions(db, id),
    // Editadas / apagadas pela equipe (outros painéis abertos também veem).
    changes: recentChanges(db, id),
    menuSelections: recentMenuSelections(db,id),
  });
});

/** Ações: assumir (Em atendimento), devolver (para a IA), finalizar, mover (arrastar no quadro), lida, nao_lida e transferir. */
export const PATCH = withStaff(async (staff, request, context: Context) => {
  const { id } = await context.params;
  const db = atendimentoDb();
  const body = await readJson(request);
  // Voltou para a IA com mensagem do cliente sem resposta: a IA responde em seguida.
  if (body.action === "devolver" || (body.action === "mover" && body.status === "ia")) {
    if (isGroupChat(getConversation(db, id).waChatId)) throw new AtendimentoError("INVALID_REQUEST", "Grupo do WhatsApp não tem IA: a equipe responde por aqui.");
    if (!aiEnabled(db)) throw new AtendimentoError("INVALID_REQUEST", "A IA está desligada. Ligue a IA no topo do Atendimento para devolver conversas para ela.");
    respondInBackground(db, id);
  }
  // Finalizar (botão, etapa ou arrastar no quadro): pede ao cliente para avaliar o atendimento.
  if (body.action === "finalizar" || (body.action === "mover" && body.status === "finalizada")) {
    const { conversation, messages } = finishAndAskReview(db, id, staff);
    deliverInBackground(db, messages);
    return json({ conversation });
  }
  switch (body.action) {
    case "etiquetas":
      return json({ conversation: setConversationTags(db, id, body.tags) });
    case "reenviar": {
      // Mensagem que falhou no WhatsApp: tenta de novo.
      const message = getMessage(db, text(body.messageId, 80));
      if (!message || message.conversationId !== id || message.delivery !== "falhou") throw new AtendimentoError("INVALID_REQUEST", "Nada para reenviar.");
      deliverInBackground(db, [message]);
      return json({ conversation: getConversation(db, id) });
    }
    case "assumir":
      return json({ conversation: assumeConversation(db, id, staff) });
    case "devolver":
      return json({ conversation: returnToAi(db, id, staff, text(body.note, 400)) });
    case "mover":
      if (!isConversationStatus(body.status)) throw new AtendimentoError("INVALID_REQUEST", "Etapa inválida.");
      return json({ conversation: moveConversation(db, id, body.status, staff) });
    case "transferir": {
      const to = staffMember(text(body.toStaffId, 80));
      if (!to) throw new AtendimentoError("INVALID_REQUEST", "Pessoa da equipe não encontrada.");
      requestTransfer(db, id, staff, to, text(body.note, 500));
      return json({ conversation: getConversation(db, id) });
    }
    case "lida":
      markConversationRead(db, id);
      return json({ conversation: getConversation(db, id) });
    case "nao_lida":
      markConversationUnread(db, id);
      return json({ conversation: getConversation(db, id) });
    case "reagir":
      return json({ message: await reactToMessage(db, id, text(body.messageId, 80), body.emoji), conversation: getConversation(db, id) });
    case "editar":
    case "apagar": {
      const change = body.action === "editar" ? { text: typeof body.text === "string" ? body.text : "" } : { remove: true as const };
      return json({ message: await changeMessage(db, id, text(body.messageId, 80), change), conversation: getConversation(db, id) });
    }
    default:
      throw new AtendimentoError("INVALID_REQUEST", "Ação desconhecida.");
  }
});
