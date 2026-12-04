import { describe, expect, it } from "vitest";
import { customSize, layout, listedMatch, minimumIssues, offered, pricing, sizeById, SIZES, summarize, type Photo } from "@/components/fotos/catalog";
import { photoFromName, photoItemName } from "@/components/staff/photoItems";

const photo = (sizeId: string, copies = 1): Photo => ({
  id: sizeId, name: "a.jpg", url: "", w: 1200, h: 1600, sizeId, paper: "brilho", copies, fit: "preencher", landscape: true,
  zoom: 1, x: 0.5, y: 0.5, border: 0.5, filter: "original", filterStrength: 100, brightness: 0, contrast: 0, saturation: 0,
});

describe("fotos retrô", () => {
  it("preço por foto cai com a quantidade (tabelas aprovadas em 20/10)", () => {
    expect(pricing("polaroid", 1).unit).toBe(8);
    expect(pricing("polaroid", 2)).toMatchObject({ unit: 6, tier: "2 a 9 fotos", nudge: { missing: 8, unit: 5.5 } });
    expect(pricing("polaroid", 49)).toMatchObject({ unit: 4, tier: "40 a 49 fotos" });
    expect(pricing("polaroid", 50)).toMatchObject({ unit: 3.5, total: 175, tier: "50 fotos ou mais" });
    expect(pricing("instax", 2)).toMatchObject({ unit: 4, total: 8, tier: "2 fotos" });
    expect(pricing("instax", 4)).toMatchObject({ unit: 3.5, tier: "4 a 10 fotos" });
    expect(pricing("instax", 12)).toMatchObject({ unit: 3, tier: "12 a 20 fotos" });
    expect(pricing("instax", 22).unit).toBe(2.75);
    expect(pricing("instax", 42)).toMatchObject({ unit: 2.25, tier: "42 a 48 fotos" });
    expect(pricing("instax", 50)).toMatchObject({ unit: 2, total: 100 });
  });

  it("no site aparece só o cartão branco: janela do modelo e sem a borda escolhida", () => {
    const g = layout({ ...photo("polaroid"), landscape: false });
    expect([g.W, g.H, g.b]).toEqual([9, 11, 0]);
    expect(g.inset.left).toBeCloseTo(0.425);
    expect(g.inset.bottom).toBeCloseTo(11 - 0.525 - 8.15);
    const instax = layout({ ...photo("instax"), landscape: false });
    expect([instax.W, instax.H]).toEqual([5.5, 8.5]);
    expect(instax.inset.top).toBeCloseTo(0.35);
  });

  it("deitada: o cartão gira e a faixa larga vai para a direita", () => {
    const g = layout(photo("instax"));
    expect([g.W, g.H]).toEqual([8.5, 5.5]);
    expect(g.inset.left).toBeCloseTo(0.35);
    expect(g.inset.right).toBeCloseTo(8.5 - 0.35 - 6.76);
    expect(g.inset.top).toBeCloseTo(5.5 - 0.27 - 4.96);
  });

  it("zoom abaixo de 100% deixa a foto menor que a área, em Preencher e em Encaixar", () => {
    const fill = layout({ ...photo("10x15"), landscape: false, zoom: 0.5 });
    expect(fill.h).toBeCloseTo(50);
    expect(fill.top).toBeCloseTo(25);
    const fit = layout({ ...photo("10x15"), landscape: false, fit: "encaixar", zoom: 0.5, x: 0 });
    expect(fit.left).toBe(0);
    expect(fit.w).toBeCloseTo(50);
  });

  it("Instax: mínimo 2 e sempre par em cada papel (contando as cópias); Polaroid aceita 1", () => {
    expect(minimumIssues([photo("instax", 1)])).toEqual(["Instax 5,5 × 8,5: mínimo de 2 fotos."]);
    expect(minimumIssues([photo("instax", 2)])).toEqual([]);
    expect(minimumIssues([photo("instax", 3)])).toEqual(["Instax 5,5 × 8,5: escolha um número par de fotos."]);
    expect(minimumIssues([{ ...photo("instax", 1), id: "a" }, { ...photo("instax", 1), id: "b" }])).toEqual([]);
    expect(minimumIssues([photo("instax", 1), { ...photo("instax", 1), id: "b", paper: "fosco" }]))
      .toEqual(["Instax 5,5 × 8,5: escolha um número par de fotos em cada papel."]);
    expect(minimumIssues([photo("polaroid", 1), photo("polaroid", 3)])).toEqual([]);
  });

  it("entra no resumo do pedido e no orçamento da equipe pelo nome", () => {
    expect(summarize([photo("instax", 6), photo("polaroid", 1)]).total).toBe(21 + 8);
    expect(sizeById("instax").label).toBe("Instax 5,5 × 8,5 cm");
    const name = photoItemName({ sizeId: "polaroid", paper: "fosco" });
    expect(name).toBe("Foto retrô Polaroid 9 × 11 cm · papel Fosco");
    expect(photoFromName(name)).toEqual({ sizeId: "polaroid", paper: "fosco" });
    expect(photoFromName("Revelação 10 × 15 cm")).toEqual({ sizeId: "10x15" });
  });
});

describe("profissional: retrô e foto com ímã (tabela de 03/11)", () => {
  it("retrô sem ímã: preço único, sem faixa; quem não é profissional segue a tabela normal", () => {
    expect(pricing("instax", 2, true).unit).toBe(0.7);
    expect(pricing("instax", 60, true).unit).toBe(0.7);
    expect(pricing("polaroid", 1, true).unit).toBe(1.5);
    expect(pricing("polaroid", 1).unit).toBe(8);
  });

  it("foto com ímã: profissional segue a tabela de 03/11 (30 × 45 não tinha: preço de todos)", () => {
    expect(pricing("ima-5x7", 4, true).unit).toBe(1.2);
    expect(pricing("ima-30x40", 1, true).unit).toBe(29);
    expect(pricing("ima-30x45", 1, true).unit).toBe(37);
    expect(pricing("ima-polaroid", 1, true).unit).toBe(4.4);
    expect(pricing("ima-instax", 2, true).total).toBe(4.5);
  });

  it("foto com ímã para todos (tabela de 01/12): preço fixo, Instax R$ 8,00 o par, mínimo de 6 no 5 × 5 e 4 no 5 × 7", () => {
    const prices = { "ima-5x5": 1.8, "ima-5x7": 2.3, "ima-6x9": 4, "ima-7x10": 4, "ima-9x12": 5.5, "ima-10x15": 5.5, "ima-13x18": 10, "ima-15x21": 10,
      "ima-20x25": 15, "ima-20x30": 15, "ima-30x40": 35, "ima-30x45": 37, "ima-polaroid": 8, "ima-instax": 4 };
    for (const [id, unit] of Object.entries(prices)) expect([id, pricing(id, 6).unit]).toEqual([id, unit]);
    expect(pricing("ima-instax", 2).total).toBe(8);
    expect(SIZES.filter((size) => size.magnet).map((size) => size.id).sort()).toEqual(Object.keys(prices).sort());
    expect(minimumIssues([photo("ima-5x5", 5)])).toEqual(["5 × 5 com ímã: mínimo de 6 fotos."]);
    expect(minimumIssues([photo("ima-5x5", 6)])).toEqual([]);
    expect(minimumIssues([photo("ima-5x7", 3)])).toEqual(["5 × 7 com ímã: mínimo de 4 fotos."]);
    expect(minimumIssues([photo("ima-instax", 3)])).toEqual(["Instax 5,5 × 8,5 com ímã: escolha um número par de fotos."]);
    expect(sizeById("ima-instax").frame).toBe(sizeById("instax").frame);
  });

  it("ímã fica dentro de cada tipo, sem atrapalhar a tabela normal e o tamanho digitado", () => {
    expect([sizeById("ima-5x5").group, sizeById("ima-30x40").group, sizeById("ima-polaroid").group]).toEqual(["revelacao", "ampliacao", "retro"]);
    expect(listedMatch("revelacao", 10, 15)?.id).toBe("10x15");
    expect(customSize("revelacao", 5, 5)?.base?.id).toBe("9x12"); // digitado não usa o tamanho com ímã como referência
    expect(customSize("ampliacao", 25, 30)?.base?.magnet).toBeUndefined();
  });

  it("nome vai e volta (orçamento da equipe e pasta)", () => {
    expect(photoItemName({ sizeId: "ima-10x15", paper: "fosco" })).toBe("Revelação 10 × 15 cm com ímã · papel Fosco");
    expect(photoFromName("Revelação 10 × 15 cm com ímã · papel Fosco")).toEqual({ sizeId: "ima-10x15", paper: "fosco" });
    expect(photoFromName("Ampliação 30 × 45 cm com ímã")).toEqual({ sizeId: "ima-30x45" });
    expect(photoFromName("Foto retrô Instax 5,5 × 8,5 cm com ímã")).toEqual({ sizeId: "ima-instax" });
  });
});

describe("Instax 7 × 10 (só equipe)", () => {
  it("tabela da Instax, em pares, 2 cartões cabem na folha deitada", () => {
    const size = sizeById("instax-7x10");
    expect(size).toMatchObject({ label: "Instax 7 × 10 cm", group: "retro", staffOnly: true });
    expect(pricing("instax-7x10", 4)).toMatchObject({ unit: 3.5, tier: "4 a 10 fotos" });
    expect(minimumIssues([photo("instax-7x10", 3)])).toEqual(["Instax 7 × 10: escolha um número par de fotos."]);
    const { card, sheet, slots, window } = size.frame!;
    for (const slot of slots) expect(slot.left + card.width <= sheet.width && slot.top + card.height <= sheet.height).toBe(true);
    expect(slots[0].left + card.width).toBeLessThan(slots[1].left);
    expect(window.left + window.width).toBeLessThan(card.width);
    expect(photoFromName(photoItemName({ sizeId: "instax-7x10", paper: "fosco" }))).toEqual({ sizeId: "instax-7x10", paper: "fosco" });
  });
  it("site só mostra para a equipe ou quando já é o escolhido", () => {
    const size = sizeById("instax-7x10");
    expect(offered(size, false)).toBe(false);
    expect(offered(size, true)).toBe(true);
    expect(offered(size, false, "instax-7x10")).toBe(true);
    expect(offered(sizeById("instax"), false)).toBe(true);
  });
});
