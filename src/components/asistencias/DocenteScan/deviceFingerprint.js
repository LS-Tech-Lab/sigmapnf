// Huella de dispositivo, usada por el backend para detectar un mismo celular
// registrando la asistencia de más de un docente en la misma sesión QR, y para los
// avisos de dispositivo compartido / nuevo del reporte RRHH (migración 0116).
// Extraído de DocenteScan.jsx.
//
// Los datos del navegador (user agent, pantalla, idioma…) son genéricos: dos teléfonos del mismo
// modelo y la misma versión dan el mismo hash, y eso produciría bloqueos y avisos falsos. Por eso se
// mezcla un identificador aleatorio que se crea una sola vez y se guarda en este navegador. Si el
// navegador no deja guardarlo (almacenamiento bloqueado), se usa solo el hash genérico de antes.

import { logger } from "../../../utils/logger";

export const LS_DEVICE_ID = "pnf_device_id";
const FORMATO_ID = /^[A-Za-z0-9-]{16,64}$/;

function generarId() {
  const c = globalThis.crypto;
  if (c?.randomUUID) return c.randomUUID();
  if (c?.getRandomValues) {
    return Array.from(c.getRandomValues(new Uint8Array(16))).map(b => b.toString(16).padStart(2, "0")).join("");
  }
  // Último recurso (navegadores sin crypto): suficiente para distinguir navegadores entre sí.
  return `${Date.now().toString(16)}${Math.random().toString(16).slice(2)}${Math.random().toString(16).slice(2)}`.padEnd(16, "0");
}

/** Identificador aleatorio de este navegador ("" si no se puede guardar). */
export function obtenerIdDispositivo() {
  try {
    const guardado = localStorage.getItem(LS_DEVICE_ID);
    if (guardado && FORMATO_ID.test(guardado)) return guardado;
    const nuevo = generarId();
    localStorage.setItem(LS_DEVICE_ID, nuevo);
    return nuevo;
  } catch {
    return "";
  }
}

export async function calcularDeviceFingerprint() {
  const raw = [
    navigator.userAgent, navigator.language,
    screen.width, screen.height, screen.colorDepth,
    new Date().getTimezoneOffset(),
    navigator.hardwareConcurrency || 0,
    navigator.platform || "",
    obtenerIdDispositivo(),
  ].join("|");

  if (window.crypto?.subtle) {
    try {
      const buf = await window.crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw));
      return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, "0")).join("");
    } catch (err) {
      logger.warn(
        "[deviceFingerprint] crypto.subtle.digest falló, usando fallback djb2 (colisionable):",
        err
      );
    }
  } else {
    logger.warn(
      "[deviceFingerprint] crypto.subtle no disponible (contexto no seguro o navegador antiguo), usando fallback djb2 (colisionable)."
    );
  }
  let h = 5381;
  for (let i = 0; i < raw.length; i++) { h = (h << 5) + h + raw.charCodeAt(i); h |= 0; }
  return Math.abs(h).toString(16);
}
