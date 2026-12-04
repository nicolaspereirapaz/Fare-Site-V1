import { describe, expect, it } from "vitest";
import { deadline, freeSize, pricing, sizeById } from "@/components/fotos/catalog";
import { photoFromName, photoItemName } from "@/components/staff/photoItems";

describe("medida e preço livres (equipe)", () => {
  it("preço fixo digitado, grupo pela medida, id e nome que voltam ao mesmo tamanho", () => {
    const size = freeSize(24, 18, 12.5)!;
    expect(size).toMatchObject({ id: "livre-18x24-1250", group: "ampliacao", price: 12.5, free: true, staffOnly: true, label: "18 × 24 cm (livre R$ 12,50)" });
    expect(sizeById(size.id)).toEqual(size);
    expect(pricing(size.id, 7)).toMatchObject({ unit: 12.5, total: 87.5 });
    expect(pricing(size.id, 7, true).unit).toBe(12.5); // profissional: vale o preço digitado
    expect(freeSize(10, 15, 3)!.group).toBe("revelacao");
    expect(deadline([{ sizeId: freeSize(60, 180, 90)!.id }])).toMatch(/3 dias úteis/);
    const name = photoItemName({ sizeId: size.id, paper: "fosco" });
    expect(name).toBe("Ampliação 18 × 24 cm (livre R$ 12,50) · papel Fosco");
    expect(photoFromName(name)).toEqual({ sizeId: size.id, paper: "fosco" });
  });
  it("recusa medida/preço fora do limite e id adulterado", () => {
    expect(freeSize(0.5, 10, 5)).toBeNull();
    expect(freeSize(70, 100, 5)).toBeNull();
    expect(freeSize(10, 15, 0)).toBeNull();
    expect(sizeById("livre-18x24-0").id).toBe("10x15");
    expect(sizeById("livre-24x18-1250").id).toBe("10x15"); // só a forma canônica (lado menor primeiro)
  });
});
