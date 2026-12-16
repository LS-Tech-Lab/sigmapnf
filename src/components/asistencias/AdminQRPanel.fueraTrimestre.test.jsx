// @vitest-environment jsdom
// AdminQRPanel — fuera del trimestre de clases: la sesión QR SÍ se puede iniciar.
//
// El personal administrativo sigue laborando después de cerrado el trimestre y necesita marcar
// entrada y salida. Antes (ASIST-2) el botón se bloqueaba; el servidor nunca exigió trimestre
// (registrar_asistencia solo valida token, sesión activa y fecha de hoy).

import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, cleanup, fireEvent, screen } from "@testing-library/react";

vi.mock("../../lib/supabase", () => ({
  supabase: { from: vi.fn(), channel: vi.fn(), removeChannel: vi.fn() },
}));
vi.mock("../../utils/manualAttendanceQueue", () => ({
  encolarAsistenciaManual: vi.fn().mockResolvedValue(undefined),
  contarPendientesManuales: vi.fn().mockResolvedValue(0),
}));
vi.mock("../../utils/qrOfflineCache", () => ({ listarSesionesCacheadas: vi.fn().mockResolvedValue([]) }));

import AdminQRPanel from "./AdminQRPanel";
import { SedeProvider } from "../../context/SedeContext";

function renderPanel(props = {}) {
  const crearSesion = vi.fn();
  render(
    <SedeProvider value={{ sedeActiva: "cabimas", sedes: [], setSedeActiva: vi.fn() }}>
      <AdminQRPanel
        profile={{ programa: "PNF Informática" }} onVerReporte={vi.fn()} onVerProyeccion={vi.fn()}
        activa={false} loading={false} error={null} sessionId={null}
        crearSesion={crearSesion} renovarManual={vi.fn()} cerrarSesion={vi.fn()}
        isOffline={false} requiereModoManual={false}
        prepararSesionOffline={vi.fn().mockResolvedValue({ ok: true, expiresAt: new Date(Date.now() + 3600_000).toISOString() })}
        permisos={{}} showToast={vi.fn()}
        {...props}
      />
    </SedeProvider>
  );
  return { crearSesion };
}
const botonIniciar = () => screen.getByRole("button", { name: /Iniciar sesión QR/ });

beforeEach(() => {
  // Solo se simula la fecha (miércoles 16/12/2026, 10:00 hora de Venezuela): el turno diurno está disponible.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-16T14:00:00Z"));
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.clearAllMocks(); });

describe("AdminQRPanel — hoy fuera del trimestre de clases", () => {
  it("sin ningún trimestre activo: avisa, pero el botón sigue habilitado", () => {
    renderPanel({ hoyEnTrimestreActivo: false, trimestreActivoInfo: null });
    const aviso = screen.getByRole("status");
    expect(aviso.textContent).toMatch(/Hoy no hay un trimestre de clases activo/);
    expect(aviso.textContent).toMatch(/personal administrativo/);
    expect(botonIniciar().disabled).toBe(false);
  });

  it("con un trimestre activo cuyo rango no incluye hoy: avisa y no bloquea", () => {
    renderPanel({ hoyEnTrimestreActivo: false, trimestreActivoInfo: { lapso: "3-2026", fecha_inicio: "2026-09-28", fecha_fin: "2026-12-11" } });
    expect(screen.getByRole("status").textContent).toMatch(/fuera del trimestre activo/);
    expect(botonIniciar().disabled).toBe(false);
  });

  it("al pulsar «Iniciar sesión QR» se crea la sesión de hoy en la sede activa", () => {
    const { crearSesion } = renderPanel({ hoyEnTrimestreActivo: false, trimestreActivoInfo: null });
    fireEvent.click(botonIniciar());
    expect(crearSesion).toHaveBeenCalledTimes(1);
    expect(crearSesion).toHaveBeenCalledWith(expect.objectContaining({ fecha: "2026-12-16", sede_id: "cabimas" }));
  });

  it("dentro del trimestre no hay aviso", () => {
    renderPanel({ hoyEnTrimestreActivo: true, trimestreActivoInfo: { lapso: "3-2026" } });
    expect(screen.queryByRole("status")).toBeNull();
    expect(botonIniciar().disabled).toBe(false);
  });

  it("mientras el dato del trimestre carga (undefined) no parpadea ningún aviso", () => {
    renderPanel({ hoyEnTrimestreActivo: undefined });
    expect(screen.queryByRole("status")).toBeNull();
  });
});
