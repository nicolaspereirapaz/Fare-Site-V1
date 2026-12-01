import { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it } from "vitest";
import {
  answerTransfer,
  assumeConversation,
  createConversation,
  dismissTransferNotice,
  getConversation,
  listConversations,
  listMessages,
  requestTransfer,
  runAtendimentoMigrations,
  transfersFor,
} from "@/lib/atendimento/repository";
import { finishAndAskReview, REVIEW_URL, reviewRequestText, sendStaffMessage } from "@/lib/atendimento/service";

let db: DatabaseSync;
const ana = { id: "staff-ana", name: "Ana Souza" };
const bruno = { id: "staff-bruno", name: "Bruno Lima" };

beforeEach(() => {
  db = new DatabaseSync(":memory:");
  runAtendimentoMigrations(db);
});

const newChat = (name = "Maria") => createConversation(db, { channel: "whatsapp", phone: "5511988887777", contactName: name, waChatId: "5511988887777@s.whatsapp.net" });

describe("transferir conversa", () => {
  it("pede, aparece para quem recebe e, aceita, a conversa passa a ser dela", () => {
    const chat = newChat();
    const transfer = requestTransfer(db, chat.id, ana, bruno, "  Cliente quer 50 canecas  ");
    expect(transfer).toMatchObject({ status: "pendente", fromStaffName: "Ana Souza", toStaffName: "Bruno Lima", note: "Cliente quer 50 canecas", contactName: "Maria" });
    expect(transfersFor(db, bruno.id).incoming.map((entry) => entry.id)).toEqual([transfer.id]);
    expect(transfersFor(db, ana.id).incoming).toEqual([]);

    const { conversation } = answerTransfer(db, transfer.id, bruno, true);
    expect(conversation).toMatchObject({ status: "em_atendimento", assignedStaffId: bruno.id, assignedStaffName: "Bruno Lima" });
    expect(transfersFor(db, bruno.id).incoming).toEqual([]);
    expect(transfersFor(db, ana.id).answered.map((entry) => entry.status)).toEqual(["aceita"]);
    const notes = listMessages(db, chat.id).filter((message) => message.author === "sistema").map((message) => message.body);
    expect(notes.at(-2)).toBe("Ana Souza pediu para transferir a conversa para Bruno Lima. Recado: Cliente quer 50 canecas");
    expect(notes.at(-1)).toContain("Bruno Lima aceitou a transferência de Ana Souza");
  });

  it("recusou: conversa fica como estava e quem pediu é avisado até marcar como visto", () => {
    const chat = newChat();
    assumeConversation(db, chat.id, ana);
    const transfer = requestTransfer(db, chat.id, ana, bruno, "");
    const { conversation } = answerTransfer(db, transfer.id, bruno, false);
    expect(conversation).toMatchObject({ status: "em_atendimento", assignedStaffId: ana.id });
    expect(transfersFor(db, ana.id).answered).toMatchObject([{ id: transfer.id, status: "recusada" }]);
    dismissTransferNotice(db, transfer.id, bruno); // só quem pediu marca
    expect(transfersFor(db, ana.id).answered).toHaveLength(1);
    dismissTransferNotice(db, transfer.id, ana);
    expect(transfersFor(db, ana.id).answered).toEqual([]);
    expect(listMessages(db, chat.id).at(-1)?.body).toBe("Bruno Lima recusou a transferência. A conversa continua com Ana Souza.");
  });

  it("só quem recebeu responde, uma vez; novo pedido cancela o anterior; não transfere para si", () => {
    const chat = newChat();
    const first = requestTransfer(db, chat.id, ana, bruno, "");
    expect(() => answerTransfer(db, first.id, ana, true)).toThrow("não é para você");
    const second = requestTransfer(db, chat.id, ana, bruno, "de novo");
    expect(transfersFor(db, bruno.id).incoming.map((entry) => entry.id)).toEqual([second.id]);
    expect(() => answerTransfer(db, first.id, bruno, true)).toThrow("já foi respondida");
    answerTransfer(db, second.id, bruno, false);
    expect(() => answerTransfer(db, second.id, bruno, true)).toThrow("já foi respondida");
    expect(() => requestTransfer(db, chat.id, ana, ana, "")).toThrow("outra pessoa");
  });
});

describe("último vendedor que respondeu", () => {
  it("é quem mandou a última mensagem da equipe", () => {
    const chat = newChat();
    expect(getConversation(db, chat.id).lastStaffName).toBeNull();
    sendStaffMessage(db, chat.id, ana, "Oi", { sign: false });
    sendStaffMessage(db, chat.id, bruno, "Tudo bem?", { sign: false });
    expect(getConversation(db, chat.id).lastStaffName).toBe("Bruno Lima");
    expect(listConversations(db).find((entry) => entry.id === chat.id)?.lastStaffName).toBe("Bruno Lima");
  });
});

describe("avaliação ao finalizar", () => {
  it("texto com o primeiro nome (ou sem nome) e o link", () => {
    expect(reviewRequestText("Maria Souza")).toBe(
      `Oii Maria, tudo bem? Poderia avaliar nosso atendimento, descrevendo brevemente o serviço que realizou conosco? Sua opinião é muito importante para nós!\n\n${REVIEW_URL}`,
    );
    expect(reviewRequestText("")).toMatch(/^Oii, tudo bem\? /);
  });

  it("finaliza e manda uma vez; conversa continua finalizada; grupo não recebe", () => {
    const chat = newChat("Maria Souza");
    const { conversation, messages } = finishAndAskReview(db, chat.id, ana);
    expect(conversation.status).toBe("finalizada");
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({ author: "vendedor", authorName: "Ana Souza", deliveredText: reviewRequestText("Maria Souza") });
    expect(getConversation(db, chat.id).status).toBe("finalizada");
    expect(finishAndAskReview(db, chat.id, ana).messages).toEqual([]);

    const group = createConversation(db, { channel: "whatsapp", phone: "120363000000", waChatId: "120363000000@g.us" });
    expect(finishAndAskReview(db, group.id, ana).messages).toEqual([]);
  });
});
