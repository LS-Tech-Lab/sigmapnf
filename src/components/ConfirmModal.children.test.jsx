// @vitest-environment jsdom
// ConfirmModal — admite contenido adicional (children) sin cambiar su uso habitual.
import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import ConfirmModal from "./ConfirmModal";

afterEach(() => cleanup());
const base = { open: true, title: "¿Seguro?", onConfirm: vi.fn(), onCancel: vi.fn() };

describe("ConfirmModal con children", () => {
  it("muestra el contenido adicional bajo el mensaje, dentro del diálogo", () => {
    render(<ConfirmModal {...base} message="Mensaje"><ul><li>Aviso A</li></ul></ConfirmModal>);
    const dlg = screen.getByRole("alertdialog");
    expect(dlg.textContent).toContain("Mensaje");
    expect(dlg.textContent).toContain("Aviso A");
  });

  it("sin children no agrega el contenedor (no regresión)", () => {
    const { container } = render(<ConfirmModal {...base} message="Mensaje" />);
    expect(container.querySelector(".cm-body")).toBeNull();
  });

  it("Cancelar tiene el foco inicial y confirma/cancela como siempre", () => {
    const onConfirm = vi.fn(); const onCancel = vi.fn();
    render(<ConfirmModal {...base} onConfirm={onConfirm} onCancel={onCancel} confirmLabel="Hacerlo"><p>x</p></ConfirmModal>);
    expect(document.activeElement.textContent).toBe("Cancelar");
    fireEvent.click(screen.getByRole("button", { name: "Hacerlo" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onCancel).toHaveBeenCalled();
  });
});
