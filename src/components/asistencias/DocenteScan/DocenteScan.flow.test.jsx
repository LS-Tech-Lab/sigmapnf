// @vitest-environment jsdom
// =====================================================================
// DocenteScan.flow.test.jsx — ARCH-8 (auditoría julio 2026, continuación):
//
// F3 pedía pruebas de "flujo de usuario completo", no solo funciones
// puras u orquestación de hooks. Este archivo cubre el flujo real que
// más docentes usan en el sistema: escanear el QR y registrar su
// asistencia, renderizando los componentes tal como los ve el usuario
// (render + fireEvent + screen), sin mockear DocenteScan ni sus
// subcomponentes — solo se mockea el cliente de Supabase.
//
// Nota: se usa getByLabelText (el método recomendado por Testing Library,
// que imita cómo un lector de pantalla encuentra el campo) ahora que UX-4
// está corregido — Campo.jsx asocia label/input vía useId(). Antes de ese
// fix este archivo usaba getByPlaceholderText como workaround; se dejó de
// usar en cuanto UX-4 se cerró, precisamente para que este test sirviera de
// guardia contra que alguien rompa esa asociación en el futuro.
//
// No se usa @testing-library/jest-dom (no está en las dependencias del
// proyecto): las aserciones "está en pantalla" se hacen con los propios
// helpers de Testing Library (getBy/queryBy lanzan o devuelven null),
// no con matchers adicionales.
//
// Casos cubiertos:
//   1. Docente nuevo (sin datos guardados en este dispositivo):
//      selector de tipo → formulario → confirmación visual → registro
//      exitoso vía RPC → pantalla de resultado con su nombre.
//   2. Cédula con formato inválido: el formulario bloquea el envío y
//      muestra el mensaje de error sin llamar a Supabase.
//   3. Docente recurrente (con datos guardados y sesión QR vigente):
//      confirma sin tener que volver a escribir cédula/nombre.
//   4. UX-33: docente primerizo cuyo token QR rotó a mitad del formulario
//      (ver useQRSession.js — rotación anti-captura-de-pantalla). Al volver
//      a escanear (nueva instancia del componente, como ocurre en el
//      dispositivo real), recupera lo que había tecleado desde el borrador
//      local en vez de empezar de cero.
// =====================================================================

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";

// Builder de Supabase "todo-terreno": encadenable (select/eq/not/order/limit)
// y también awaitable directamente (thenable), porque el código real usa
// ambos patrones según la consulta (`.maybeSingle()` explícito en unas,
// `await` directo sobre el builder en otras — igual que el cliente real).
function makeTableMock(result = { data: null, error: null }) {
  const builder = {};
  ["select", "eq", "not", "order", "limit"].forEach((m) => {
    builder[m] = vi.fn(() => builder);
  });
  builder.maybeSingle = vi.fn(() => Promise.resolve(result));
  builder.then = (resolve) => resolve(result);
  return builder;
}

vi.mock("../../../lib/supabase", () => ({
  supabase: {
    from: vi.fn(),
    rpc: vi.fn(),
  },
}));

import { supabase } from "../../../lib/supabase";
import DocenteScan from "./index.jsx";
import { LS_KEY, LS_KEY_BORRADOR } from "./cedula";

function irA(token) {
  window.history.pushState({}, "", token ? `/scan?token=${token}` : "/scan");
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  Object.defineProperty(navigator, "onLine", { value: true, writable: true, configurable: true });
  // Sin fila de docente/asistencia previa: la búsqueda de autocompletado
  // (docentes / asistencias_diarias) no encuentra nada, pero no rompe el flujo.
  supabase.from.mockImplementation(() => makeTableMock({ data: null, error: null }));
  // SEDE-3/4: el autocompletado por cédula ahora pasa por la RPC
  // buscar_docente_scan (antes eran SELECT directos a docentes/
  // asistencias_diarias, ver DocenteScan/index.jsx). Se deja un default
  // "no encontrado" acá para que dispare o no dispare el debounce de
  // 450ms no afecte a los tests que solo les interesa registrar_asistencia
  // — cada test que sí le importa registrar_asistencia sobreescribe esta
  // rama con mockImplementation propio.
  supabase.rpc.mockImplementation((fn) => {
    if (fn === "buscar_docente_scan") return Promise.resolve({ data: { encontrado: false }, error: null });
    return Promise.resolve({ data: null, error: null });
  });
});

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe("DocenteScan — flujo de docente nuevo", () => {
  it("registra la entrada de principio a fin y muestra el resultado exitoso", async () => {
    irA("qr-token-123");
    supabase.rpc.mockImplementation((fn) => {
      if (fn === "buscar_docente_scan") return Promise.resolve({ data: { encontrado: false }, error: null });
      return Promise.resolve({
        data: {
          ok: true,
          tipo: "ENTRADA",
          mensaje: "Entrada registrada correctamente.",
          horario_hoy: null,
          dia_semana: null,
        },
        error: null,
      });
    });

    render(<DocenteScan />);

    // Paso 1: selector de tipo de registro
    const btnEntrada = await screen.findByRole("button", { name: /marcar entrada/i });
    fireEvent.click(btnEntrada);

    // Paso 2: formulario (primera vez)
    const inputCedula = await screen.findByLabelText(/cédula de identidad/i);
    const inputNombre = screen.getByLabelText(/nombre completo/i);
    fireEvent.change(inputCedula, { target: { value: "V-12345678" } });
    fireEvent.change(inputNombre, { target: { value: "Prof. Ana Pérez" } });
    fireEvent.click(screen.getByRole("button", { name: /^registrar mi entrada$/i }));

    // Paso 3: confirmación visual de los datos antes de enviarlos
    expect(await screen.findByText(/verifica tus datos/i)).toBeTruthy();
    expect(screen.getByText("12345678")).toBeTruthy();
    expect(screen.getByText("Prof. Ana Pérez")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /confirmar y registrar mi entrada/i }));

    // Paso 4: se llamó al RPC con el payload correcto (cédula normalizada).
    // No se afirma un conteo total exacto: el debounce de 450ms del
    // autocompletado (buscar_docente_scan) puede o no haber disparado
    // según cuánto tardó en correr el test hasta acá — lo que importa es
    // que registrar_asistencia se llamó, y una sola vez.
    await waitFor(() => expect(supabase.rpc).toHaveBeenCalledWith(
      "registrar_asistencia",
      expect.objectContaining({
        p_token: "qr-token-123",
        p_cedula_docente: "12345678",
        p_nombre_docente: "Prof. Ana Pérez",
        p_tipo: "ENTRADA",
      })
    ));
    expect(supabase.rpc.mock.calls.filter(([fn]) => fn === "registrar_asistencia")).toHaveLength(1);

    // Paso 5: pantalla de resultado exitoso con el nombre del docente
    expect(await screen.findByText(/entrada registrada correctamente/i)).toBeTruthy();
    expect(screen.getByText("Prof. Ana Pérez")).toBeTruthy();

    // Efecto colateral esperado: los datos quedan guardados en este
    // dispositivo para la próxima vez que el mismo docente escanee.
    const guardado = JSON.parse(localStorage.getItem(LS_KEY));
    expect(guardado.cedula).toBe("12345678");
    expect(guardado.nombre).toBe("Prof. Ana Pérez");
  });

  it("bloquea el envío si la cédula no tiene un formato válido, sin llamar a Supabase", async () => {
    irA("qr-token-123");

    render(<DocenteScan />);

    fireEvent.click(await screen.findByRole("button", { name: /marcar entrada/i }));

    const inputCedula = await screen.findByLabelText(/cédula de identidad/i);
    const inputNombre = screen.getByLabelText(/nombre completo/i);
    // Cédula con letras y muy corta tras normalizar -> formato inválido
    fireEvent.change(inputCedula, { target: { value: "abc-12" } });
    fireEvent.change(inputNombre, { target: { value: "Prof. Ana Pérez" } });
    fireEvent.click(screen.getByRole("button", { name: /^registrar mi entrada$/i }));

    expect(
      await screen.findByText(/eso no parece una cédula válida/i)
    ).toBeTruthy();
    expect(supabase.rpc).not.toHaveBeenCalled();
  });
});

describe("DocenteScan — UX-33: recuperación de borrador tras rotación de token", () => {
  it("precarga cédula y nombre desde el borrador y los limpia tras registrar con éxito", async () => {
    // Simula lo que dejó guardado el intento anterior: el docente estaba
    // escribiendo cuando el token rotó, así que nunca llegó a haber datos
    // confirmados (LS_KEY), solo el borrador con debounce.
    localStorage.setItem(LS_KEY_BORRADOR, JSON.stringify({
      cedula: "12345678",
      nombre: "Prof. Ana Pérez",
      guardadoEn: Date.now(),
    }));

    irA("qr-token-nuevo-tras-rescan");
    supabase.rpc.mockImplementation((fn) => {
      if (fn === "buscar_docente_scan") return Promise.resolve({ data: { encontrado: false }, error: null });
      return Promise.resolve({
        data: { ok: true, tipo: "ENTRADA", mensaje: "Entrada registrada correctamente." },
        error: null,
      });
    });

    render(<DocenteScan />);
    fireEvent.click(await screen.findByRole("button", { name: /marcar entrada/i }));

    // El formulario aparece con los campos ya llenos, sin que el docente
    // tenga que volver a escribir nada, más el aviso de recuperación.
    const inputCedula = await screen.findByLabelText(/cédula de identidad/i);
    const inputNombre = screen.getByLabelText(/nombre completo/i);
    expect(inputCedula.value).toBe("12345678");
    expect(inputNombre.value).toBe("Prof. Ana Pérez");
    expect(screen.getByText(/recuperamos lo que estabas escribiendo/i)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /^registrar mi entrada$/i }));
    fireEvent.click(await screen.findByRole("button", { name: /confirmar y registrar mi entrada/i }));

    await waitFor(() => expect(supabase.rpc).toHaveBeenCalledWith(
      "registrar_asistencia",
      expect.objectContaining({ p_cedula_docente: "12345678", p_nombre_docente: "Prof. Ana Pérez" })
    ));

    // El borrador no debe sobrevivir a un registro exitoso: ya se convirtió
    // en datos confirmados (LS_KEY), no tiene sentido conservarlo aparte.
    await waitFor(() => expect(localStorage.getItem(LS_KEY_BORRADOR)).toBeNull());
    expect(JSON.parse(localStorage.getItem(LS_KEY)).cedula).toBe("12345678");
  });

  it("ignora un borrador vencido y muestra el formulario en blanco", async () => {
    localStorage.setItem(LS_KEY_BORRADOR, JSON.stringify({
      cedula: "99999999",
      nombre: "Prof. Vencido",
      guardadoEn: Date.now() - 60 * 60000, // 1 hora — supera el TTL de 20 min
    }));

    irA("qr-token-x");
    render(<DocenteScan />);
    fireEvent.click(await screen.findByRole("button", { name: /marcar entrada/i }));

    const inputCedula = await screen.findByLabelText(/cédula de identidad/i);
    expect(inputCedula.value).toBe("");
    expect(screen.queryByText(/recuperamos lo que estabas escribiendo/i)).toBeNull();
  });

  it("el botón 'No es lo mío' limpia el borrador y el formulario", async () => {
    localStorage.setItem(LS_KEY_BORRADOR, JSON.stringify({
      cedula: "12345678",
      nombre: "Prof. Ana Pérez",
      guardadoEn: Date.now(),
    }));

    irA("qr-token-x");
    render(<DocenteScan />);
    fireEvent.click(await screen.findByRole("button", { name: /marcar entrada/i }));

    await screen.findByLabelText(/cédula de identidad/i);
    fireEvent.click(screen.getByRole("button", { name: /no es lo mío/i }));

    expect(screen.getByLabelText(/cédula de identidad/i).value).toBe("");
    expect(screen.getByLabelText(/nombre completo/i).value).toBe("");
    expect(localStorage.getItem(LS_KEY_BORRADOR)).toBeNull();
  });
});

describe("DocenteScan — flujo de docente recurrente con datos guardados", () => {
  it("usa los datos guardados en el dispositivo sin pedirlos de nuevo", async () => {
    localStorage.setItem(
      LS_KEY,
      JSON.stringify({
        cedula: "87654321",
        nombre: "Prof. Luis Rojas",
        fecha: new Date().toISOString().slice(0, 10),
        guardadoEn: Date.now(),
      })
    );
    // La validación inicial llama a la RPC pública validar_token_qr (0118) para confirmar que el
    // token del QR sigue vigente hoy antes de mostrar los datos guardados. (Antes consultaba la
    // tabla qr_sessions, que anon no puede leer, con una columna inexistente: este mock aceptaba
    // cualquier columna y por eso el error nunca se detectó.)
    supabase.rpc.mockImplementation((fn) => {
      if (fn === "validar_token_qr") return Promise.resolve({ data: true, error: null });
      return Promise.resolve({
        data: { ok: true, tipo: "ENTRADA", mensaje: "Entrada registrada correctamente." },
        error: null,
      });
    });

    irA("qr-token-vigente");
    render(<DocenteScan />);

    fireEvent.click(await screen.findByRole("button", { name: /marcar entrada/i }));

    // No debe pedir el formulario: pasa directo a la pantalla de confirmación.
    expect(await screen.findByText(/confirma que eres tú para continuar/i)).toBeTruthy();
    expect(screen.getByText("Prof. Luis Rojas")).toBeTruthy();
    expect(screen.queryByLabelText(/cédula de identidad/i)).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /^confirmar mi entrada$/i }));

    // Este flujo salta directo a "confirmación" (datos ya guardados en el
    // dispositivo) y nunca pasa por "formulario", así que el autocompletado
    // por cédula (buscar_docente_scan) ni se dispara: solo hay dos RPC,
    // la validación del token y registrar_asistencia.
    await waitFor(() => expect(supabase.rpc).toHaveBeenCalledTimes(2));
    expect(supabase.rpc).toHaveBeenCalledWith("validar_token_qr", { p_token: "qr-token-vigente" });
    expect(supabase.from).not.toHaveBeenCalledWith("qr_sessions");
    expect(supabase.rpc).toHaveBeenCalledWith(
      "registrar_asistencia",
      expect.objectContaining({ p_cedula_docente: "87654321", p_nombre_docente: "Prof. Luis Rojas" })
    );
  });
});
