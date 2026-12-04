import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { SizePicker } from "@/components/fotos/shared";

describe("editor: medida e preço livres", () => {
  it("cliente não vê; equipe digita medida e preço e escolhe para a foto", async () => {
    const { unmount } = render(<SizePicker layout="list" onChange={() => {}} value="10x15" />);
    expect(screen.queryByText(/Medida e preço livres/)).toBeNull();
    unmount();
    const onChange = vi.fn();
    render(<SizePicker layout="list" onChange={onChange} staff value="10x15" />);
    await userEvent.click(screen.getByRole("button", { name: "+ Medida e preço livres (equipe)" }));
    await userEvent.type(screen.getAllByLabelText("Largura em cm").at(-1)!, "18");
    await userEvent.type(screen.getAllByLabelText("Altura em cm").at(-1)!, "24");
    await userEvent.type(screen.getByLabelText("Preço por foto em reais"), "12,50");
    expect(screen.getByText(/Ampliação 18 × 24 \(livre R\$ 12,50\)/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Usar" }));
    expect(onChange).toHaveBeenCalledWith("livre-18x24-1250");
  });
});
