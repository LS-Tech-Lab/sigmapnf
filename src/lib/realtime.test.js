import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Cliente falso que imita lo que hace la librería real al cerrar un canal: removeChannel() emite
// "CLOSED" de vuelta al callback de subscribe() de ESE canal, de forma síncrona. Ese eco era lo que
// producía la recursión infinita ("Maximum call stack size exceeded") y la tormenta de reintentos.
const creados = [];
const removeChannel = vi.fn();
vi.mock("./supabase", () => ({
  supabase: {
    channel: vi.fn((nombre) => {
      const ch = { nombre, cb: null, on() { return ch; }, subscribe(cb) { ch.cb = cb; return ch; } };
      creados.push(ch);
      return ch;
    }),
    removeChannel: (ch) => removeChannel(ch),
  },
}));
vi.mock("../utils/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() } }));

import { suscribirCambiosRemotos } from "./realtime";

const opts = { lapso: "3-2026", onHorariosChange: vi.fn(), onDocentesChange: vi.fn(), onMateriasChange: vi.fn() };

beforeEach(() => {
  vi.useFakeTimers();
  creados.length = 0;
  removeChannel.mockReset();
  removeChannel.mockImplementation((ch) => { ch.cb?.("CLOSED"); return Promise.resolve("ok"); }); // eco real
});
afterEach(() => { vi.useRealTimers(); });

describe("suscribirCambiosRemotos — reconexión", () => {
  it("una caída descarta el canal UNA vez y agenda UN solo reintento (sin recursión)", () => {
    suscribirCambiosRemotos(opts);
    expect(creados).toHaveLength(1);

    expect(() => creados[0].cb("CHANNEL_ERROR")).not.toThrow();
    expect(removeChannel).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(2999);
    expect(creados).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(creados).toHaveLength(2); // exactamente un canal nuevo, no una avalancha
  });

  it("el eco de CLOSED tras removeChannel no vuelve a disparar el descarte", () => {
    suscribirCambiosRemotos(opts);
    creados[0].cb("CLOSED");
    creados[0].cb("CLOSED");
    creados[0].cb("CHANNEL_ERROR");
    expect(removeChannel).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(60_000);
    expect(creados).toHaveLength(2);
  });

  it("reintenta con backoff exponencial (3 s, 6 s) y SUBSCRIBED reinicia la cuenta", () => {
    suscribirCambiosRemotos(opts);
    creados[0].cb("CLOSED");
    vi.advanceTimersByTime(3000);
    expect(creados).toHaveLength(2);

    creados[1].cb("CHANNEL_ERROR");
    vi.advanceTimersByTime(5999);
    expect(creados).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(creados).toHaveLength(3);

    creados[2].cb("SUBSCRIBED");
    creados[2].cb("CLOSED");
    vi.advanceTimersByTime(3000); // volvió a 3 s
    expect(creados).toHaveLength(4);
  });

  it("si removeChannel rechaza, no queda ninguna promesa sin manejar", async () => {
    removeChannel.mockImplementation(() => Promise.reject(new Error("sin red")));
    suscribirCambiosRemotos(opts);
    creados[0].cb("CHANNEL_ERROR");
    await Promise.resolve();
    vi.advanceTimersByTime(3000);
    expect(creados).toHaveLength(2); // y vitest no reporta rechazos sin manejar
  });

  it("al cancelar descarta el canal y no reconecta aunque haya un reintento pendiente", () => {
    const cancelar = suscribirCambiosRemotos(opts);
    creados[0].cb("CLOSED");
    removeChannel.mockClear();
    cancelar();
    expect(removeChannel).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(60_000);
    expect(creados).toHaveLength(1);
  });

  it("una caída ocurrida después de cancelar se ignora", () => {
    const cancelar = suscribirCambiosRemotos(opts);
    cancelar();
    removeChannel.mockClear();
    creados[0].cb("CLOSED");
    expect(removeChannel).not.toHaveBeenCalled();
    vi.advanceTimersByTime(60_000);
    expect(creados).toHaveLength(1);
  });
});
