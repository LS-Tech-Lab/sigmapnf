// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { ModalConfirm } from "./shared";

afterEach(cleanup);
const montar = (props = {}) => {
  const onConfirm = vi.fn(), onCancel = vi.fn();
  render(<ModalConfirm titulo="Eliminar usuario" mensaje="Esta acción no se puede deshacer." onConfirm={onConfirm} onCancel={onCancel} {...props} />);
  return { onConfirm, onCancel };
};

describe("ModalConfirm — semántica de diálogo", () => {
  it("expone un alertdialog con nombre y descripción", () => {
    montar();
    const d = screen.getByRole("alertdialog", { name: "Eliminar usuario" });
    expect(d.getAttribute("aria-modal")).toBe("true");
    expect(d.getAttribute("aria-describedby")).toBeTruthy();
    expect(document.getElementById(d.getAttribute("aria-describedby")).textContent).toBe("Esta acción no se puede deshacer.");
  });

  it("enfoca primero la acción segura (Cancelar)", () => {
    montar();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Cancelar" }));
  });

  it("Escape y el clic en el fondo cancelan; el clic dentro no", () => {
    const { onCancel } = montar();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onCancel).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("alertdialog"));
    expect(onCancel).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("alertdialog").parentElement);
    expect(onCancel).toHaveBeenCalledTimes(2);
  });

  it("Confirmar ejecuta la acción una sola vez", () => {
    const { onConfirm, onCancel } = montar();
    fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onCancel).not.toHaveBeenCalled();
  });

  it("la variante no peligrosa conserva su clase", () => {
    montar({ peligro: false });
    expect(screen.getByRole("button", { name: "Confirmar" }).className).toContain("shared-confirm-btn--safe");
  });
});
