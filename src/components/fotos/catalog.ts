// Regras do fluxo de fotos que valem no navegador e no servidor: tamanhos, preços, prazo, corte e resumo do pedido.
// Sem React e sem CSS, para o servidor recalcular preço e gerar o arquivo pronto para imprimir.

export type SizeId = string;
export type Paper = "brilho" | "fosco";
export type PrintSize = { width: number; height: number };
export type SizeGroup = "revelacao" | "retro" | "ampliacao" | "grande" | "painel";
/**
 * Foto retrô (cm): cartão branco com a janela da foto. Na impressão os cartões vão numa folha 10,2 × 15,2 cinza,
 * que a loja recorta depois; no site aparece só o cartão branco com a foto.
 */
export type Frame = {
  card: PrintSize;
  window: { left: number; top: number; width: number; height: number };
  sheet: PrintSize;
  /** Onde cada cartão fica na folha (canto superior esquerdo). Instax: 2 por folha. */
  slots: { left: number; top: number }[];
};
export type Size = {
  id: SizeId; label: string; size: PrintSize; group: SizeGroup;
  tier?: "p" | "m"; // revelação: coluna da tabela por quantidade
  prices?: [number, number]; // ampliação: 1 a 10 fotos, acima de 10
  price?: number; // grande formato e foto com ímã: preço fixo
  min?: number; // quantidade mínima do tamanho (foto com ímã 5 × 5 e 5 × 7)
  magnet?: boolean; // foto com ímã: todos os clientes, fora da tabela normal e do tamanho digitado
  custom?: boolean; // tamanho digitado pelo cliente
  base?: Size; // revelação/ampliação digitada: tamanho da tabela usado como referência
  extra?: number; // acréscimo por foto sobre o tamanho de referência
  real?: PrintSize; // tamanho real impresso pela máquina (Print Size Setup), em cm
  frame?: Frame; // foto retrô: moldura fixa (sem borda nem orientação)
  steps?: { min: number; unit: number }[]; // foto retrô: preço por foto a partir de cada quantidade (a 1ª é o mínimo)
  free?: boolean; // medida e preço livres digitados pela equipe (o preço vai no id: livre-18x24-1250)
  staffOnly?: boolean; // só a equipe escolhe (orçamento, pedido e link das fotos aberto pela equipe); o site não mostra
};
export const num = (n: number) => String(n).replace(".", ",");
const cm = (w: number, h: number) => ({ id: `${w}x${h}`, label: `${num(w)} × ${num(h)} cm`, size: { width: w, height: h } });
// Tamanho real (mm, lado menor × lado maior) tirado do cadastro da máquina (Print Size Setup, sem as versões "B" com borda).
const mm = (short: number, long: number): PrintSize => ({ width: short / 10, height: long / 10 });
const rev = (w: number, h: number, tier: "p" | "m", real: PrintSize): Size => ({ ...cm(w, h), group: "revelacao", tier, real });
const amp = (w: number, h: number, a: number, b: number, real: PrintSize): Size => ({ ...cm(w, h), group: "ampliacao", prices: [a, b], real });
// Grandes formatos: faixas da tabela da loja. Cada faixa vale até um lado menor × lado maior;
// um tamanho entra na primeira faixa em que cabe. Sem preço = sob consulta.
export const BIG_BANDS: { short: number; long: number; label: string; price: number | null }[] = [
  { short: 30, long: 60, label: "Até 30 × 60", price: 42 },
  { short: 39, long: 60, label: "31 × 40 a 39 × 60", price: 64 },
  { short: 45, long: 61, label: "40 × 50 a 45 × 61", price: 69 },
  { short: 50, long: 61, label: "46 × 60 a 50 × 61", price: 79.9 },
  { short: 50, long: 76, label: "50 × 70 a 50 × 76", price: 89.9 },
  { short: 50, long: 100, label: "50 × 80 a 50 × 100", price: 139.9 },
  { short: 60, long: 100, label: "60 × 70 a 60 × 100", price: 149.9 },
  { short: 60, long: 120, label: "60 × 101 a 60 × 120", price: 195 },
  { short: 60, long: 150, label: "60 × 121 a 60 × 150", price: null },
  { short: 60, long: 250, label: "60 × 151 a 60 × 250", price: 330 },
];
export const BIG_MAX = { short: 60, long: 250 };
export function bigBand(w: number, h: number) {
  const short = Math.min(w, h);
  const long = Math.max(w, h);
  return BIG_BANDS.find((band) => short <= band.short && long <= band.long) ?? null;
}
const big = (w: number, h: number): Size => ({ ...cm(w, h), group: "grande", price: bigBand(w, h)!.price! });
// Painel fotográfico em madeira: papel fotográfico aplicado em MDF de 3,5 cm com laterais pretas (fornecedor).
// Preço fixo por painel, por faixa da tabela de 23/11; só os tamanhos da tabela (sem tamanho digitado).
export const PAINEL_BANDS: { sizes: [number, number][]; price: number }[] = [
  { sizes: [[15, 21], [20, 20]], price: 100 },
  { sizes: [[20, 25], [20, 30]], price: 105 },
  { sizes: [[24, 30], [25, 30], [30, 30]], price: 115 },
  { sizes: [[28, 35], [30, 40], [30, 45]], price: 133.75 },
  { sizes: [[40, 50], [40, 60], [50, 60]], price: 212.5 },
  { sizes: [[50, 70], [50, 75]], price: 265 },
  { sizes: [[50, 80], [50, 90]], price: 321.25 },
  { sizes: [[60, 70], [60, 80]], price: 402.5 },
  { sizes: [[60, 90], [60, 100]], price: 452.5 },
  { sizes: [[60, 120], [60, 150]], price: 527.5 },
];
export const PAINEL_SIZES: Size[] = PAINEL_BANDS.flatMap((band) =>
  band.sizes.map(([w, h]) => ({ ...cm(w, h), id: `painel-${w}x${h}`, group: "painel" as const, price: band.price })));
// Fotos retrô: medidas do modelo da loja ("Design sem nome.pdf"). Preços aprovados em 20/10.
// Instax sai 2 por folha: faixas e quantidades sempre em número par.
const retro = (id: string, name: string, frame: Frame, steps: { min: number; unit: number }[]): Size =>
  ({ id, label: `${name} ${num(frame.card.width)} × ${num(frame.card.height)} cm`, size: frame.card, group: "retro", frame, steps });
const SHEET_PORTRAIT = { width: 10.2, height: 15.2 };
const SHEET_LANDSCAPE = { width: 15.2, height: 10.2 };
export const RETRO_SIZES: Size[] = [
  retro("polaroid", "Polaroid", {
    card: { width: 9, height: 11 }, window: { left: 0.425, top: 0.525, width: 8.15, height: 8.15 },
    sheet: SHEET_PORTRAIT, slots: [{ left: 0.6, top: 2.1 }],
  }, [{ min: 1, unit: 8 }, { min: 2, unit: 6 }, { min: 10, unit: 5.5 }, { min: 20, unit: 5 }, { min: 30, unit: 4.5 }, { min: 40, unit: 4 }, { min: 50, unit: 3.5 }]),
  retro("instax", "Instax", {
    card: { width: 5.5, height: 8.5 }, window: { left: 0.27, top: 0.35, width: 4.96, height: 6.76 },
    sheet: SHEET_LANDSCAPE, slots: [{ left: 1.95, top: 0.85 }, { left: 7.75, top: 0.85 }],
  }, [{ min: 2, unit: 4 }, { min: 4, unit: 3.5 }, { min: 12, unit: 3 }, { min: 22, unit: 2.75 }, { min: 32, unit: 2.5 }, { min: 42, unit: 2.25 }, { min: 50, unit: 2 }]),
];
/**
 * Instax 7 × 10 (04/12): modelo só da equipe, com a tabela da Instax. 2 por folha deitada (7 + 7 cabe nos 15,2).
 * Janela na mesma proporção da Instax 5,5 × 8,5 (faixa larga embaixo).
 */
export const STAFF_RETRO_SIZES: Size[] = [{
  ...retro("instax-7x10", "Instax", {
    card: { width: 7, height: 10 }, window: { left: 0.35, top: 0.4, width: 6.3, height: 7.95 },
    sheet: SHEET_LANDSCAPE, slots: [{ left: 0.4, top: 0.1 }, { left: 7.8, top: 0.1 }],
  }, RETRO_SIZES[1].steps!),
  staffOnly: true,
}];
/** Tamanho aparece na escolha? Só da equipe: para a equipe, ou quando já é o escolhido (veio do orçamento). */
export const offered = (size: Size, staff: boolean, current?: SizeId | null) => staff || !size.staffOnly || size.id === current;

// Foto com ímã (todos os clientes, tabela de 01/12): tamanhos próprios dentro de cada tipo, na subtabela "Revelação com ímã",
// "Ampliação com ímã"… Preço fixo por foto. 5 × 5: mínimo de 6; 5 × 7: mínimo de 4.
// Tamanho real da máquina igual ao da revelação/ampliação de mesma medida.
const ima = (group: SizeGroup, w: number, h: number, price: number, real?: PrintSize, min?: number): Size =>
  ({ ...cm(w, h), id: `ima-${w}x${h}`, label: `${num(w)} × ${num(h)} cm com ímã`, group, magnet: true, price, real, min });
const withMagnet = (size: Size, price: number): Size =>
  ({ ...size, id: `ima-${size.id}`, label: `${size.label} com ímã`, magnet: true, steps: undefined, price });
export const IMA_SIZES: Size[] = [
  ima("revelacao", 5, 5, 1.8, undefined, 6), ima("revelacao", 5, 7, 2.3, undefined, 4), ima("revelacao", 6, 9, 4), ima("revelacao", 7, 10, 4),
  ima("revelacao", 9, 12, 5.5, mm(89, 127)), ima("revelacao", 10, 15, 5.5, mm(102, 152)),
  ima("revelacao", 13, 18, 10, mm(127, 178)), ima("revelacao", 15, 21, 10, mm(152, 216)),
  ima("ampliacao", 20, 25, 15, mm(203, 254)), ima("ampliacao", 20, 30, 15, mm(203, 305)),
  ima("ampliacao", 30, 40, 35, mm(305, 406)), ima("ampliacao", 30, 45, 37, mm(305, 457)),
  // Retrô com ímã: mesma moldura da retrô. Polaroid R$ 8,00; Instax R$ 8,00 o par (2 fotos).
  withMagnet(RETRO_SIZES[0], 8), withMagnet(RETRO_SIZES[1], 4),
];
/** Cliente profissional com ímã: continua a tabela de 03/11 (mais barata). 30 × 45 não tinha: segue a de todos. */
const PRO_IMA_PRICES: Record<string, number> = {
  "ima-5x5": 1.2, "ima-5x7": 1.2, "ima-6x9": 2, "ima-7x10": 2, "ima-9x12": 3.9, "ima-10x15": 3.9, "ima-13x18": 6.6, "ima-15x21": 6.6,
  "ima-20x25": 11.6, "ima-20x30": 11.6, "ima-30x40": 29, "ima-polaroid": 4.4, "ima-instax": 2.25,
};

// Tabelas da loja (imagens de WhatsApp de 16/10). Grandes formatos: lista aprovada; outros tamanhos sob consulta.
export const SIZES: Size[] = [
  rev(9, 12, "p", mm(89, 127)), rev(10, 15, "p", mm(102, 152)), rev(13, 18, "m", mm(127, 178)),
  // 15 × 20 (04/12): mesmo preço da 15 × 21 (coluna "m" e tabela profissional).
  rev(15, 20, "m", mm(152, 203)), rev(15, 21, "m", mm(152, 216)),
  ...RETRO_SIZES,
  ...STAFF_RETRO_SIZES,
  // 20 × 20: não estava na tabela de preços; mesmo valor da 20 × 30.
  amp(20, 20, 11, 10, mm(203, 203)), amp(20, 25, 11, 10, mm(203, 254)), amp(20, 30, 11, 10, mm(203, 305)), amp(21, 30, 12, 11, mm(210, 305)),
  amp(24, 30, 16, 15, mm(240, 305)), amp(30, 30, 24, 23, mm(305, 305)), amp(30, 40, 29, 29, mm(305, 406)), amp(30, 42, 32, 31, mm(305, 420)),
  amp(30, 45, 33, 32, mm(305, 457)),
  big(30, 60), big(40, 50), big(40, 60), big(45, 60), big(50, 60), big(50, 70), big(50, 75), big(50, 80),
  big(50, 90), big(50, 100), big(60, 80), big(60, 90), big(60, 100), big(60, 120), big(60, 180), big(60, 200),
  ...IMA_SIZES,
  ...PAINEL_SIZES,
];
// Tamanho digitado pelo cliente:
// - revelação e ampliação: cobra como o menor tamanho da tabela em que ele cabe, + R$ 1,00 (revelação) ou + R$ 3,00 (ampliação);
// - grandes formatos: entra na faixa de preço em que cabe.
export const CUSTOM_EXTRA: Record<SizeGroup, number> = { revelacao: 1, retro: 0, ampliacao: 3, grande: 0, painel: 0 };
// Medidas de um tamanho da tabela: a comercial e a real da máquina (lado menor × lado maior).
const measures = (size: Size) => [size.size, size.real].filter((m): m is PrintSize => !!m);
export const same = (a: number, b: number) => Math.abs(a - b) < 0.05;
/** Cabe no tamanho da tabela? Vale a maior medida entre a comercial e a real (o que a máquina imprime). */
const fits = (size: Size, short: number, long: number) =>
  measures(size).some((m) => short <= Math.min(m.width, m.height) + 0.001 && long <= Math.max(m.width, m.height) + 0.001);
export const isListed = (id: SizeId) => SIZES.some((item) => item.id === id);
const PREFIX: Record<SizeGroup, string> = { revelacao: "rev", retro: "retro", ampliacao: "amp", grande: "big", painel: "painel" };

/** Tamanho da tabela igual ao digitado (medida comercial ou real, em qualquer orientação), se houver. */
export function listedMatch(group: SizeGroup, w: number, h: number) {
  const short = Math.min(w, h);
  const long = Math.max(w, h);
  return SIZES.find((size) => size.group === group && !size.magnet && measures(size).some((m) => same(m.width, short) && same(m.height, long))) ?? null;
}
/**
 * Medida e preço livres (só a equipe, no editor): qualquer medida até 60 × 250 cm e o preço por foto digitado,
 * sem tabela nem acréscimo. O grupo (prazo, documento) sai da medida: cabe na revelação, na ampliação ou é grande formato.
 */
export function freeSize(w: number, h: number, price: number): Size | null {
  const short = Math.round(Math.min(w, h) * 10) / 10;
  const long = Math.round(Math.max(w, h) * 10) / 10;
  const cents = Math.round(price * 100);
  if (!(short >= 1) || short > BIG_MAX.short || long > BIG_MAX.long || !(cents >= 1) || cents > 1_000_000) return null;
  const group = (["revelacao", "ampliacao"] as const).find((item) => SIZES.some((size) => size.group === item && !size.magnet && fits(size, short, long))) ?? "grande";
  return {
    ...cm(short, long), id: `livre-${short}x${long}-${cents}`, label: `${num(short)} × ${num(long)} cm (livre R$ ${(cents / 100).toFixed(2).replace(".", ",")})`,
    group, price: cents / 100, free: true, staffOnly: true,
  };
}
/** Monta o tamanho digitado; null quando não dá para cobrar (grande demais para o grupo ou sob consulta). */
export function customSize(group: SizeGroup, w: number, h: number): Size | null {
  const short = Math.min(w, h);
  const long = Math.max(w, h);
  // Foto retrô só nos modelos da loja (a moldura é fixa); painel só nos tamanhos do fornecedor.
  if (!(short > 0) || group === "retro" || group === "painel") return null;
  const id = `${PREFIX[group]}-${short}x${long}`;
  if (group === "grande") {
    const price = bigBand(short, long)?.price;
    return price ? { ...cm(short, long), id, group, price, custom: true } : null;
  }
  const base = SIZES.find((size) => size.group === group && !size.magnet && fits(size, short, long));
  if (!base) return null;
  const extra = CUSTOM_EXTRA[group];
  return {
    ...cm(short, long), id, group, custom: true, base, extra,
    ...(group === "revelacao" ? { tier: base.tier } : { prices: [base.prices![0] + extra, base.prices![1] + extra] as [number, number] }),
  };
}
export function sizeById(id: SizeId): Size {
  const listed = SIZES.find((item) => item.id === id);
  if (listed) return listed;
  const free = /^livre-([\d.]+)x([\d.]+)-(\d+)$/.exec(id);
  if (free) {
    const size = freeSize(Number(free[1]), Number(free[2]), Number(free[3]) / 100);
    if (size?.id === id) return size;
  }
  const match = /^(rev|amp|big)-([\d.]+)x([\d.]+)$/.exec(id);
  const group = (Object.keys(PREFIX) as SizeGroup[]).find((key) => PREFIX[key] === match?.[1]);
  return (match && group && customSize(group, Number(match[2]), Number(match[3]))) || SIZES[1];
}
/** `proNote`: aviso para o cliente profissional (preço único, sem faixa de quantidade; foto com ímã na subtabela). */
export const SIZE_GROUPS: { id: SizeGroup; label: string; item: string; note: string; proNote?: string }[] = [
  { id: "revelacao", label: "Revelação", item: "Revelação", note: "Quanto mais fotos do mesmo tamanho, menor o preço. Tamanho digitado: preço do tamanho em que ele cabe + R$ 1,00. Com ímã: preço fixo por foto; 5 × 5 com mínimo de 6 fotos e 5 × 7 com mínimo de 4. Pronto em 1 hora após o pagamento.",
    proNote: "Tabela profissional: preço único por foto, em qualquer quantidade. Tamanho digitado segue o preço normal. Com ímã: 5 × 5 com mínimo de 6 fotos e 5 × 7 com mínimo de 4. Pronto em 1 hora após o pagamento." },
  { id: "retro", label: "Fotos retrô", item: "Foto retrô", note: "Estilo Polaroid e Instax, com a moldura branca. Quanto mais fotos do mesmo modelo, menor o preço. Instax: sempre em número par. Pronto em 1 hora após o pagamento.",
    proNote: "Tabela profissional: preço único por foto, em qualquer quantidade. Instax: sempre em número par. Instax ou Polaroid já montada: escolha Revelação 7 × 10 ou 10 × 15 com ímã. Pronto em 1 hora após o pagamento." },
  { id: "ampliacao", label: "Ampliações", item: "Ampliação", note: "Preço por foto: de 1 a 10 ou acima de 10 do mesmo tamanho. Tamanho digitado: preço do tamanho em que ele cabe + R$ 3,00. Pronto em 1 hora após o pagamento.",
    proNote: "Tabela profissional: preço único por foto, em qualquer quantidade. Outros tamanhos e tamanho digitado seguem o preço normal. Pronto em 1 hora após o pagamento." },
  { id: "grande", label: "Grandes formatos", item: "Grande formato", note: "Escolha um tamanho ou digite o seu: o preço segue a faixa da tabela. Pronto em 3 dias úteis.",
    proNote: "Tabela profissional: preço único por foto, em qualquer quantidade. Outros tamanhos e tamanho digitado seguem o preço normal. Pronto em 3 dias úteis." },
  { id: "painel", label: "Painel em madeira", item: "Painel Fotográfico em Madeira",
    note: "Papel fotográfico profissional aplicado em painel de MDF de 3,5 cm, com laterais pintadas de preto. A foto cobre a frente toda, sem borda. Preço por painel. Pronto em 3 dias úteis." },
];
/** Foto padrão do produto de cada grupo (carrinho e equipe; as fotos do cliente não aparecem). */
export const PHOTO_PRODUCT_IMAGE: Record<SizeGroup, string> = {
  revelacao: "/images/revelacao/01-pilha-fotos-10x15.webp",
  retro: "/images/revelacao/06-fotos-retro.webp",
  ampliacao: "/images/revelacao/04-ampliacao-30x45-parede.webp",
  grande: "/images/revelacao/05-grande-formato-60x90.webp",
  painel: "/images/revelacao/07-painel-madeira.webp",
};
export const groupOf = (id: SizeGroup) => SIZE_GROUPS.find((group) => group.id === id)!;
/** Painel em madeira é produto à parte, aberto só pelo menu "Fotos": nunca aparece junto dos tipos de foto (e vice-versa). */
export const groupsFor = (group: SizeGroup | null) => SIZE_GROUPS.filter((item) => (item.id === "painel") === (group === "painel"));
/** Preço que aparece no botão do tamanho (revelação depende da quantidade, então não mostra). */
export function sizePriceHint(size: Size) {
  // Preço fixo primeiro: ampliação com ímã tem `price`, sem `prices`.
  if (size.price !== undefined) return brl(size.price);
  if (size.group === "ampliacao") return brl(size.prices![0]);
  if (size.base) return `${size.base.label.replace(" cm", "")} + ${brl(size.extra!)}`;
  if (size.steps) return `${brl(size.steps[0].unit)}${pairs(size) > 1 ? " · em pares" : ""}`;
  return null;
}
/** Prazo do pedido: sai tudo junto quando o item mais demorado ficar pronto. */
export function deadline(photos: { sizeId: SizeId }[]) {
  const groups = new Set(photos.map((photo) => sizeById(photo.sizeId).group));
  if (!groups.has("grande") && !groups.has("painel")) return "Pronto em 1 hora após o pagamento.";
  const which = groups.has("grande") && groups.has("painel") ? "grandes formatos e painel em madeira" : groups.has("grande") ? "grandes formatos" : "painel em madeira";
  return `Com ${which}, o pedido fica pronto em 3 dias úteis após o pagamento.`;
}
export const PAPERS: { id: Paper; label: string }[] = [
  { id: "brilho", label: "Brilho" },
  { id: "fosco", label: "Fosco" },
];
export const paperLabel = (paper: Paper) => (paper === "brilho" ? "Brilho" : "Fosco");

export const TIERS: { min: number; max: number | null; label: string; p: number; m: number }[] = [
  { min: 1, max: 1, label: "1 foto", p: 6, m: 9 },
  { min: 2, max: 9, label: "2 a 9 fotos", p: 3.5, m: 7 },
  { min: 10, max: 50, label: "10 a 50 fotos", p: 3, m: 6 },
  { min: 51, max: 100, label: "51 a 100 fotos", p: 2.5, m: 5 },
  { min: 101, max: 250, label: "101 a 250 fotos", p: 1.8, m: 4.5 },
  { min: 251, max: 500, label: "251 a 500 fotos", p: 1.5, m: 4 },
  { min: 501, max: 999, label: "501 a 999 fotos", p: 1.3, m: 3.5 },
  { min: 1000, max: null, label: "1000 fotos ou mais", p: 1, m: 2.5 },
];
export const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** Fotos por folha de impressão (Instax: 2). A quantidade tem de ser múltipla disso. */
const pairs = (size: Size) => size.frame?.slots.length ?? 1;
/** Faixa da tabela retrô: "1 foto", "2 a 9 fotos", "50 fotos ou mais" (Instax anda de 2 em 2). */
export function stepLabel(size: Size, i: number) {
  const steps = size.steps!;
  const from = steps[i].min;
  if (!steps[i + 1]) return `${from} fotos ou mais`;
  const to = steps[i + 1].min - pairs(size);
  return to === from ? `${from} ${from === 1 ? "foto" : "fotos"}` : `${from} a ${to} fotos`;
}

/**
 * Tabela de Revelação Profissional (clientes que se cadastraram pelo convite): preço único por foto,
 * sem faixa de quantidade. Só os tamanhos da tabela; os outros (tamanho digitado…) seguem o preço normal.
 * Retrô sem ímã (03/11): Instax R$ 0,70 e Polaroid R$ 1,50. Foto com ímã: tabela profissional própria (PRO_IMA_PRICES).
 */
export const PRO_PRICES: Record<string, number> = {
  "9x12": 1, "10x15": 1, "13x18": 2, "15x20": 2, "15x21": 2, "20x25": 4.3, "20x30": 4.3, "24x30": 5.4, "30x30": 8,
  "30x40": 14, "30x45": 14, "30x60": 30, "40x50": 58, "45x60": 58, "50x60": 65, "50x70": 74, "50x75": 74, "60x100": 120,
  instax: 0.7, polaroid: 1.5,
  ...Object.fromEntries(IMA_SIZES.map((size) => [size.id, PRO_IMA_PRICES[size.id] ?? size.price!])),
};

/** Preço de um tamanho: cada tamanho conta a sua própria faixa. `pro`: cliente profissional (tabela própria). */
export function pricing(sizeId: SizeId, total: number, pro = false) {
  const size = sizeById(sizeId);
  const result = (unit: number, tier: string, nudge: { missing: number; unit: number } | null) =>
    ({ unit, tier, total: Math.round(total * unit * 100) / 100, nudge });
  if (pro && PRO_PRICES[size.id] !== undefined) return result(PRO_PRICES[size.id], "tabela profissional", null);
  const ref = size.base ? ` · como ${size.base.label.replace(" cm", "")} + ${brl(size.extra!)}` : "";
  if (size.price !== undefined) return result(size.price, "preço fixo", null);
  if (size.steps) {
    // Faixa = última quantidade mínima alcançada (abaixo da primeira, vale a primeira).
    const steps = size.steps;
    let index = 0;
    steps.forEach((step, i) => { if (total >= step.min) index = i; });
    const next = steps[index + 1];
    return result(steps[index].unit, stepLabel(size, index), next ? { missing: next.min - total, unit: next.unit } : null);
  }
  if (size.group === "ampliacao") {
    const [upTo10, above10] = size.prices!;
    return total > 10
      ? result(above10, `acima de 10 fotos${ref}`, null)
      : result(upTo10, `1 a 10 fotos${ref}`, above10 < upTo10 ? { missing: 11 - total, unit: above10 } : null);
  }
  const extra = size.extra ?? 0;
  const col = size.tier!;
  const index = TIERS.findIndex((tier) => total >= tier.min && (tier.max === null || total <= tier.max));
  const unit = index >= 0 ? TIERS[index][col] + extra : 0;
  const next = index >= 0 ? TIERS[index + 1] : undefined;
  return result(unit, index >= 0 ? `${TIERS[index].label}${ref}` : "", next && next[col] + extra < unit ? { missing: next.min - total, unit: next[col] + extra } : null);
}

export type Fit = "preencher" | "encaixar";
export type FilterId = "original" | "pb" | "sepia" | "vivo" | "quente";
export const FILTERS: { id: FilterId; label: string; css: string }[] = [
  { id: "original", label: "Original", css: "none" },
  { id: "pb", label: "Preto e branco", css: "grayscale(1) contrast(1.05)" },
  { id: "sepia", label: "Sépia", css: "sepia(0.75) contrast(1.02) brightness(1.02)" },
  { id: "vivo", label: "Vivo", css: "saturate(1.45) contrast(1.08)" },
  { id: "quente", label: "Quente", css: "sepia(0.22) saturate(1.25) hue-rotate(-8deg) brightness(1.04)" },
];
export const BORDERS: { cm: number; label: string }[] = [
  { cm: 0, label: "Sem borda" },
  { cm: 0.3, label: "3 mm" },
  { cm: 0.5, label: "5 mm" },
  { cm: 1, label: "1 cm" },
];

/** Envio da foto para o servidor (sobe enquanto o cliente edita). */
export type PhotoUploadState = { status: "enviando" | "pronto" | "erro"; progress: number; convertedFrom?: string | null };

export type Photo = {
  id: string; name: string; url: string; w: number; h: number;
  /** Id do arquivo no servidor, quando o envio terminou. */
  uploadId?: string; upload?: PhotoUploadState;
  sizeId: SizeId; paper: Paper; copies: number;
  fit: Fit; landscape: boolean; zoom: number; x: number; y: number; border: number; filter: FilterId; filterStrength: number;
  brightness: number; contrast: number; saturation: number;
};

export const ADJUSTMENTS = [
  { key: "brightness", label: "Brilho" },
  { key: "contrast", label: "Contraste" },
  { key: "saturation", label: "Saturação" },
] as const;

/** Filtro + ajustes (0 = sem mudança, de -50 a +50) num único filtro CSS. */
export function photoCss(photo: Photo, filter: FilterId = photo.filter) {
  const preset = FILTERS.find((item) => item.id === filter)!.css;
  const adjust = `brightness(${100 + photo.brightness}%) contrast(${100 + photo.contrast}%) saturate(${100 + photo.saturation}%)`;
  return preset === "none" ? adjust : `${preset} ${adjust}`;
}

/** Geometria da impressão: tudo em % da área da foto (dentro da borda), sem medir a tela. */
/** Medida que sai da máquina: a real quando cadastrada, senão a comercial. */
export const printSize = (size: Size) => size.real ?? size.size;
/** "10,2 × 15,2 cm" quando o tamanho real é diferente do comercial; senão null. */
export function realLabel(size: Size) {
  const real = size.real;
  if (!real || (real.width === size.size.width && real.height === size.size.height)) return null;
  return `${num(real.width)} × ${num(real.height)} cm`;
}

/** Zoom da foto: abaixo de 1 a foto fica menor que a área e sobra branco (em Preencher e em Encaixar). */
export const ZOOM = { min: 0.5, max: 4 };

export function layout(photo: Photo) {
  const size = sizeById(photo.sizeId);
  const frame = size.frame;
  const print = printSize(size);
  const short = frame ? frame.card.width : Math.min(print.width, print.height);
  const long = frame ? frame.card.height : Math.max(print.width, print.height);
  const W = photo.landscape ? long : short;
  const H = photo.landscape ? short : long;
  // Foto retrô: janela fixa da moldura (sem borda escolhida). Deitada = cartão girado, faixa larga à direita.
  const b = frame || size.group === "painel" ? 0 : photo.border; // painel: a foto cobre a frente toda
  /** Margem branca entre o papel/cartão e a foto, em cm, em cada lado. */
  let inset = frame
    ? { left: frame.window.left, top: frame.window.top, right: short - frame.window.left - frame.window.width, bottom: long - frame.window.top - frame.window.height }
    : { left: b, top: b, right: b, bottom: b };
  if (frame && photo.landscape) inset = { left: inset.top, top: inset.right, right: inset.bottom, bottom: inset.left };
  const iw = W - inset.left - inset.right;
  const ih = H - inset.top - inset.bottom;
  const ai = iw / ih;
  const am = photo.w / photo.h;
  // Preencher cobre a área, Encaixar mostra a foto inteira; depois o zoom e a posição valem nos dois.
  const [baseW, baseH] = (am > ai) === (photo.fit === "preencher") ? [(am / ai) * 100, 100] : [100, (ai / am) * 100];
  const w = baseW * photo.zoom;
  const h = baseH * photo.zoom;
  // x/y de 0 a 1: maior que a área escolhe o pedaço visível; menor, onde a foto fica no branco.
  const left = -(w - 100) * photo.x;
  const top = -(h - 100) * photo.y;
  const dpi = Math.round(photo.w / (((w / 100) * iw) / 2.54));
  return { W, H, b, inset, w, h, left, top, dpi };
}

export function quality(dpi: number) {
  if (dpi >= 300) return { label: "Ótima", tone: "great" };
  if (dpi >= 150) return { label: "Boa", tone: "good" };
  if (dpi >= 96) return { label: "Aceitável", tone: "ok" };
  return { label: "Baixa", tone: "low" };
}

/** Resumo por tamanho (cada tamanho tem sua faixa de preço), com as linhas de papel dentro. */
export function summarize(photos: Photo[], pro = false) {
  // Tamanhos da lista + os digitados pelo cliente (grandes formatos).
  const ids = [...new Set([...SIZES.map((size) => size.id), ...photos.map((photo) => photo.sizeId)])];
  const sizes = ids.map(sizeById).map((size) => {
    const list = photos.filter((photo) => photo.sizeId === size.id);
    const copies = list.reduce((sum, photo) => sum + photo.copies, 0);
    const papers = PAPERS.map((paper) => {
      const ofPaper = list.filter((photo) => photo.paper === paper.id);
      return { paper: paper.id, photos: ofPaper, copies: ofPaper.reduce((sum, photo) => sum + photo.copies, 0) };
    }).filter((line) => line.copies);
    return { size, photos: list, copies, papers, price: pricing(size.id, copies, pro) };
  }).filter((group) => group.copies);
  return { sizes, copies: sizes.reduce((sum, g) => sum + g.copies, 0), total: Math.round(sizes.reduce((sum, g) => sum + g.price.total, 0) * 100) / 100 };
}

/**
 * Tamanhos que não fecham a folha: abaixo do mínimo ou, na Instax (2 por folha), número ímpar.
 * A folha é montada por papel, então o par conta em cada papel. Vazio = pode fechar o pedido.
 */
export function minimumIssues(photos: Photo[]) {
  return summarize(photos).sizes.flatMap((group) => {
    const name = group.size.label.replace(" cm", "");
    const per = pairs(group.size);
    const min = group.size.min ?? group.size.steps?.[0].min;
    if (min && group.copies < min) return [`${name}: mínimo de ${min} fotos.`];
    if (per > 1 && group.papers.some((line) => line.copies % per)) {
      return [`${name}: escolha um número par de fotos${group.papers.length > 1 ? " em cada papel" : ""}.`];
    }
    return [];
  });
}

/** Texto do pedido de fotos para a mensagem do WhatsApp (uma linha por tamanho + papel). */
export function photoOrderLines(photos: Photo[], pro = false) {
  const summary = summarize(photos, pro);
  if (!summary.copies) return [];
  const lines = summary.sizes.flatMap((group) => group.papers.map((line) => [
    `• ${groupOf(group.size.group).item} ${group.size.label} — papel ${paperLabel(line.paper)}`,
    `  ${line.photos.length} ${line.photos.length === 1 ? "foto" : "fotos"} · ${line.copies} ${line.copies === 1 ? "cópia" : "cópias"} · ${brl(line.copies * group.price.unit)} (${brl(group.price.unit)} cada)`,
  ]).flat());
  return [
    "Revelação de fotos:",
    ...lines,
    `Total das fotos: ${brl(summary.total)}`,
    deadline(summary.sizes.flatMap((group) => group.photos)),
    "Arquivos: envio aqui na conversa, como documento, para não perder qualidade.",
  ];
}

/** O que vai para o servidor de cada foto (sem a imagem: ela já subiu, só o id do envio e os ajustes). */
export const photoPayload = (photo: Photo) => ({
  uploadId: photo.uploadId, sizeId: photo.sizeId, paper: photo.paper, copies: photo.copies, fit: photo.fit, landscape: photo.landscape,
  zoom: photo.zoom, x: photo.x, y: photo.y, border: photo.border, filter: photo.filter, filterStrength: photo.filterStrength,
  brightness: photo.brightness, contrast: photo.contrast, saturation: photo.saturation,
});
