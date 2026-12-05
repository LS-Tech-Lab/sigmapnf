import React from "react";

// Fix ARCH-13 (auditoría 9 de julio): extraído de LogsView.jsx sin cambios
// de lógica. Compartido por TabSesiones y TabAuditoria.
//
// ARCH-42: mezcla intencional y estable de formatters + configs (EVENTO_CONFIG/
// ACCION_CONFIG) + los badges que los consumen. Solo afecta Fast Refresh en
// desarrollo.
/* eslint-disable react-refresh/only-export-components */

export function fmtDateTime(iso) {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("es-VE", {
    day: "2-digit", month: "short", year: "numeric",
    hour: "2-digit", minute: "2-digit",
  });
}

export function fmtDate(iso) {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("es-VE", {
    day: "2-digit", month: "short", year: "numeric",
  });
}

// ── Configuraciones de eventos y acciones ─────────────────────────────
export const EVENTO_CONFIG = {
  login:          { label: "Inicio de sesión", icon: "ti-circle-check",    color: "#1a7a55", bg: "#ecf6f0" },
  logout:         { label: "Cierre de sesión", icon: "ti-circle-x",        color: "#b3362d", bg: "#fbeeec" },
  login_fallido:  { label: "Intento fallido",  icon: "ti-alert-triangle",  color: "#b45f06", bg: "#fbf5e6" },
};

export const ACCION_CONFIG = {
  IMPORTAR_EXCEL:      { icon: "ti-file-import",   color: "#1f3499" },
  BORRAR_HORARIOS:     { icon: "ti-trash",          color: "#b3362d" },
  EDITAR_DOCENTE:      { icon: "ti-pencil",         color: "#0F766E" },
  UNIFICAR_DOCENTE:    { icon: "ti-git-merge",      color: "#0F766E" },
  EDITAR_MATERIA:      { icon: "ti-pencil",         color: "#0F766E" },
  UNIFICAR_MATERIA:    { icon: "ti-git-merge",      color: "#0F766E" },
  CERRAR_TRIMESTRE:    { icon: "ti-lock",           color: "#6b46c1" },
  CREAR_TRIMESTRE:     { icon: "ti-school",         color: "#2a45c0" },
  RESTAURAR_BACKUP:    { icon: "ti-restore",        color: "#b45f06" },
  EXPORTAR_BACKUP:     { icon: "ti-package-export", color: "#556176" },
  CREAR_USUARIO:       { icon: "ti-user-plus",      color: "#2a45c0" },
  EDITAR_USUARIO:      { icon: "ti-user-edit",      color: "#3d495c" },
  ACTIVAR_USUARIO:     { icon: "ti-user-check",     color: "#1a7a55" },
  DESACTIVAR_USUARIO:  { icon: "ti-user-off",       color: "#b3362d" },
  GESTIONAR_USUARIO:   { icon: "ti-users",          color: "#6b46c1" },
  // M-1: acciones de roles (añadidas con el fix de auditoría de roles)
  CREAR_ROL:           { icon: "ti-shield-plus",    color: "#2a45c0" },
  EDITAR_ROL:          { icon: "ti-shield-check",   color: "#0F766E" },
  ELIMINAR_ROL:        { icon: "ti-shield-off",     color: "#b3362d" },
};

// Fix UX-5/SEC-3 (auditoría QA 5/jul/2026, Fase 2): EVENTO_CONFIG/ACCION_CONFIG
// son objetos fijos hardcodeados arriba — no son "dato" en el sentido que
// bloquea CSP. Las clases .lv-c-<evento>/.lv-a-<accion> (ver src/index.css)
// reemplazan el fondo/color que antes se inyectaba vía estilo inline.
export function eventoClass(evento) {
  const key = (evento || "").toLowerCase();
  return EVENTO_CONFIG[key] ? `lv-c-${key}` : "lv-c-default";
}
export function accionClass(accion) {
  const key = (accion || "").toLowerCase();
  return ACCION_CONFIG[accion?.toUpperCase()] ? `lv-a-${key}` : "lv-a-default";
}

export function EventoBadge({ evento }) {
  const cfg = EVENTO_CONFIG[evento] || { label: evento, icon: "ti-info-circle" };
  return (
    <span className={`lv-evento-badge ${eventoClass(evento)}`}>
      <i className={`ti ${cfg.icon} lv-evento-badge-icon`} aria-hidden="true" />
      {cfg.label}
    </span>
  );
}

export function AccionBadge({ accion }) {
  const cfg = ACCION_CONFIG[accion] || { icon: "ti-info-circle" };
  return (
    <span className={`lv-accion-badge ${accionClass(accion)}`}>
      <i className={`ti ${cfg.icon} lv-accion-badge-icon`} aria-hidden="true" />
      {accion.replace(/_/g, " ")}
    </span>
  );
}
