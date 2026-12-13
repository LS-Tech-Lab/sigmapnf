/**
 * usuarios/shared.jsx
 *
 * Constantes, helpers y micro-componentes compartidos por todos los
 * sub-módulos de Gestión de Usuarios y Roles.
 *
 * ARCH-42: la mezcla de constantes/helpers/micro-componentes es intencional
 * y estable — todos son consumidos juntos por los mismos sub-módulos. Solo
 * afecta Fast Refresh en desarrollo.
 */
/* eslint-disable react-refresh/only-export-components */
import { useEffect, useId, useRef } from "react";
import useFocusTrap from "../../hooks/useFocusTrap";

import './shared.css';
import { roleColorClass } from '../../constants';

// ─── Catálogo de permisos ─────────────────────────────────────────────────────
export const GRUPOS_PERMISOS = [
  {
    grupo: "Horarios",
    icono: "ti-calendar-event",
    items: [
      { key: "puedeVerTodo",             label: "Ver todos los programas",   desc: "Puede cambiar entre todos los PNF sin restricción" },
      { key: "puedeEditarHorarios",      label: "Editar horarios",           desc: "Arrastrar y colocar bloques, editar in-line" },
      { key: "puedeBorrarHorarios",      label: "Borrar horarios",           desc: "Eliminar bloques y vaciar trimestres completos" },
      { key: "puedeGestionarTrimestres", label: "Gestionar trimestres",      desc: "Cambiar el lapso activo, crear/eliminar trimestres" },
    ],
  },
  {
    grupo: "Catálogos académicos",
    icono: "ti-book-2",
    items: [
      { key: "puedeEditarDocentes",  label: "Editar docentes",  desc: "Crear, renombrar y agregar cédulas a docentes" },
      { key: "puedeEditarMaterias",  label: "Editar materias",  desc: "Crear y renombrar unidades curriculares" },
      { key: "puedeImportarExcel",   label: "Importar Excel",   desc: "Cargar horarios desde archivo .xlsx" },
    ],
  },
  {
    grupo: "Respaldo de datos",
    icono: "ti-database",
    items: [
      { key: "puedeHacerBackup",     label: "Exportar backup",  desc: "Descargar JSON con todos los datos del sistema" },
      { key: "puedeRestaurarBackup", label: "Restaurar backup", desc: "Sobrescribir datos desde un archivo de respaldo" },
    ],
  },
  {
    grupo: "Módulo QR",
    icono: "ti-qrcode",
    items: [
      { key: "puedeGestionarQR",          label: "Gestionar QR",              desc: "Abrir sesiones QR, ver proyección, cerrar sesiones" },
      { key: "puedeVerReporteAsistencias", label: "Ver reporte de asistencias", desc: "Consultar y exportar el historial de asistencias" },
      { key: "puedeBorrarSesiones",       label: "Borrar sesiones",           desc: "Eliminar sesiones QR ya cerradas del historial" },
      { key: "puedeBorrarReportes",       label: "Borrar reportes",           desc: "Eliminar registros de asistencia en el reporte por rango" },
    ],
  },
  {
    grupo: "Administración",
    icono: "ti-shield-lock",
    items: [
      { key: "puedeGestionarUsuarios", label: "Gestionar usuarios", desc: "Crear, editar, activar/desactivar cuentas" },
      { key: "puedeGestionarRoles",    label: "Gestionar roles",    desc: "Crear/editar roles y definir sus permisos" },
      { key: "puedeVerLogs",           label: "Ver registros",      desc: "Consultar el historial de acciones del sistema" },
      { key: "puedeVerAuditoria",      label: "Ver auditoría",      desc: "Ver quién hizo qué y cuándo" },
      // ADMIN-3 (14 ago): faltaba en este catálogo -- se agregó a
      // PERMISOS_BASE (useAuth.js) y al rol admin en la migración 0096,
      // pero no acá, así que ModalRol.jsx contaba 22 permisos marcados
      // contra un total de 21 (TODOS_LOS_PERMISOS no lo incluía).
      { key: "puedeBorrarAuditoria",   label: "Borrar auditoría",   desc: "Eliminar registros de auditoría (audit_logs). La purga se auto-registra como nuevo evento de auditoría." },
      { key: "puedeConfigurarReportes", label: "Configurar reportes", desc: "Personalizar logo, colores y textos del membrete de los reportes imprimibles" },
      { key: "puedeVerTodasLasSedes",  label: "Ver todas las sedes", desc: "Acceder y gestionar todas las sedes en vez de quedar fijo a una sola (SEDE-1/2)" },
      { key: "puedeGestionarSedes",    label: "Gestionar sedes",     desc: "Crear sedes nuevas, renombrarlas, reordenarlas y activarlas/desactivarlas (SEDE-17)" },
      { key: "puedeGestionarPlantillas", label: "Gestionar plantillas de planillas", desc: "Configurar las columnas y el formato de impresión de las planillas de asistencia, por sede" },
    ],
  },
  // RRHH-1 (0105): reporte mensual de asistencia en el formato oficial de Recursos Humanos.
  {
    grupo: "Reporte para RRHH",
    icono: "ti-file-spreadsheet",
    items: [
      { key: "puedeVerReporteRRHH",         label: "Generar y revisar reporte RRHH", desc: "Generar el reporte mensual de asistencia y revisar sus excepciones" },
      { key: "puedeAutorizarReporteRRHH",   label: "Autorizar reporte RRHH",         desc: "Autorizar (bloquear), marcar como enviado y confirmar el reporte mensual" },
      { key: "puedeGestionarNovedadesRRHH", label: "Gestionar novedades y feriados", desc: "Registrar reposos, vacaciones, justificaciones y días no laborables" },
    ],
  },
];

export const TODOS_LOS_PERMISOS = GRUPOS_PERMISOS.flatMap(g => g.items.map(i => i.key));

// ─── Helpers ──────────────────────────────────────────────────────────────────
// hex2rgba() se eliminó (5/jul/2026, cierre de SEC-3): era la última fuente de
// color arbitrario en tiempo de ejecución (recibía form.color/r.color, un
// hex libre); con el <input type="color"> quitado de ModalRol.jsx y
// roleColorClass() cubriendo los 10 COLORES_PRESET con clases fijas, ya no
// tenía ningún llamador en todo el repo — quedaba como código muerto, tenía
// además un bug latente (ver AUDITORIA_INDICE.md, pasada del 5/jul) al
// recibir strings tipo "var(--brand-500)" en vez de un hex real.

export const COLORES_PRESET = [
  "var(--color-role-coord)", "var(--brand-600)", "#0F766E", "var(--color-text-mid)", "var(--color-success)",
  "var(--color-danger)", "var(--color-warning)", "#0891B2", "#9333EA", "#BE185D",
];

export const EMOJIS_PRESET = ["👤", "👑", "🏛️", "📋", "📷", "🔑", "🛡️", "📊", "🎓", "🖥️", "📌", "⚙️"];

// ─── Micro-componentes ────────────────────────────────────────────────────────
export function Badge({ color, children }) {
  return (
    <span className={`shared-badge ${roleColorClass(color)}`}>
      {children}
    </span>
  );
}

export function Spinner() {
  return <div className="shared-spinner" />;
}

/**
 * Confirmación de acciones destructivas (eliminar, borrar, vaciar). Se usa en todo el módulo de
 * administración, registros, sedes, programas y reportes.
 *
 * Semántica de diálogo para teclado y lectores de pantalla: role="alertdialog" con nombre y
 * descripción, foco atrapado y devuelto al cerrar (useFocusTrap), foco inicial en "Cancelar" (la
 * acción segura), cierre con Escape y al pulsar el fondo. Antes era un <div> sin ninguna de estas
 * garantías, a diferencia del ConfirmModal general.
 */
export function ModalConfirm({ titulo, mensaje, onConfirm, onCancel, peligro = true }) {
  const dialogRef = useRef(null);
  const tituloId = useId();
  const mensajeId = useId();
  useFocusTrap(dialogRef, true);

  useEffect(() => {
    dialogRef.current?.querySelector(".shared-confirm-cancel")?.focus();
  }, []);

  useEffect(() => {
    const alPulsar = (e) => { if (e.key === "Escape") onCancel?.(); };
    document.addEventListener("keydown", alPulsar);
    return () => document.removeEventListener("keydown", alPulsar);
  }, [onCancel]);

  return (
    <div className="shared-confirm-backdrop" onClick={onCancel} role="presentation">
      <div
        ref={dialogRef}
        className="shared-confirm-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={tituloId}
        aria-describedby={mensajeId}
        onClick={(e) => e.stopPropagation()}
      >
        <h3 id={tituloId} className="shared-confirm-title">{titulo}</h3>
        <p id={mensajeId} className="shared-confirm-msg">{mensaje}</p>
        <div className="shared-confirm-actions">
          <button type="button" onClick={onCancel} className="shared-confirm-cancel">Cancelar</button>
          <button type="button" onClick={onConfirm} className={`shared-confirm-btn${peligro ? '' : ' shared-confirm-btn--safe'}`}>Confirmar</button>
        </div>
      </div>
    </div>
  );
}
