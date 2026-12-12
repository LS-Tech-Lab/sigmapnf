import React, { useEffect, useRef } from "react";
import PropTypes from "prop-types";
import { roleColorClass } from "../constants";
import { useSedeContext } from "../context/SedeContext";
import useTema from "../hooks/useTema";

// Apariencia: "Claro" es el valor por defecto; "Automático" sigue la configuración del dispositivo.
const OPCIONES_TEMA = [
  { valor: "claro",  texto: "Claro",      icono: "ti-sun",            ayuda: "Siempre claro" },
  { valor: "oscuro", texto: "Oscuro",     icono: "ti-moon",           ayuda: "Siempre oscuro" },
  { valor: "auto",   texto: "Automático", icono: "ti-device-desktop", ayuda: "Sigue la configuración de tu dispositivo" },
];

/**
 * Menú desplegable de usuario.
 * Usado tanto en HorariosLayout (variant="horarios") como en AsistenciasModulo (variant="asistencias").
 */
export default function UserMenu({
  profile,
  rolLabel,
  rolColor,
  open,
  onToggle,
  onClose,
  onCambiarPassword,
  onLogout,
  sessionStart,       // Date | null — expuesto por useAuth
  variant = "horarios",
}) {
  const { preferencia, cambiar: cambiarTema } = useTema();
  const moverTema = (e, i) => {
    // Patrón radiogroup: flechas mueven la selección y el foco
    const paso = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!paso) return;
    e.preventDefault();
    const sig = OPCIONES_TEMA[(i + paso + OPCIONES_TEMA.length) % OPCIONES_TEMA.length];
    cambiarTema(sig.valor);
    e.currentTarget.parentElement.querySelector(`[data-valor="${sig.valor}"]`)?.focus();
  };
  // SEDE-10: badge de sede activa. UserMenu es el único elemento común a
  // los 3 módulos (Horarios/Asistencias/Admin) — mejor ubicación lógica
  // para un indicador que debe verse sin importar en qué módulo esté el
  // usuario, en vez de duplicar el badge en cada topbar. Se lee del
  // SedeContext directamente (mismo patrón que useAppDataContext() en
  // HorariosTopbar.jsx) en lugar de agregar props nuevas a los 3
  // llamadores: los 3 módulos ya están envueltos en <SedeProvider/> desde
  // App.jsx, así que no hace falta prop-drilling.
  //
  // Se muestra para TODOS los roles, no solo quienes pueden elegir sede
  // (puedeVerTodasLasSedes): un usuario con sede fija también se
  // beneficia de confirmar de un vistazo en qué sede está trabajando,
  // sobre todo ahora que sigmapnf gestiona sedes independientes con
  // datos aislados entre sí (ver conflictos_horario_detalle, SEDE-9).
  const { sedeActiva, sedes } = useSedeContext();
  const sedeNombre = sedes?.find((s) => s.id === sedeActiva)?.nombre || sedeActiva || null;

  // Formatear tiempo transcurrido desde el login
  const tiempoSesion = (() => {
    if (!sessionStart) return null;
    const mins = Math.floor((Date.now() - sessionStart.getTime()) / 60000);
    if (mins < 1)  return "Ahora mismo";
    if (mins < 60) return `${mins} min`;
    const h = Math.floor(mins / 60), m = mins % 60;
    return m > 0 ? `${h}h ${m}min` : `${h}h`;
  })();

  // Fix UX-48 (auditoría UI/UX de élite, 15 ago): el dropdown solo cerraba
  // con clic en el overlay (`um-menu-overlay`) — sin Escape, un usuario
  // navegando solo con teclado no tenía forma de cerrarlo sin tabular hasta
  // salir del documento. A diferencia de AdminMenu (botón trigger vive en
  // un componente padre distinto), acá el trigger es local — no requiere
  // prop nueva. Devuelve el foco al propio botón al cerrar.
  const triggerRef = useRef(null);
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e) => {
      if (e.key !== "Escape") return;
      onClose();
      triggerRef.current?.focus();
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  return (
    <div className="um-root">
      {/* Badge visible sin abrir el menú — quick-glance, no requiere clic.
          En pantallas muy angostas se oculta (ver media query en
          index.css) para no competir con hamburguesa/búsqueda/back-btn;
          en ese caso sigue disponible dentro del dropdown (más abajo). */}
      {sedeNombre && (
        <span className="um-sede-badge" title="Sede activa">
          <i className="ti ti-building-community" aria-hidden="true" />
          {sedeNombre}
        </span>
      )}
      <button
        ref={triggerRef}
        onClick={onToggle}
        title="Menú de usuario"
        aria-label="Menú de usuario"
        aria-haspopup="menu"
        aria-expanded={open}
        className={`um-trigger-btn ${open ? "um-trigger-btn--open" : ""}`}
      >
        <div className="um-avatar">
          {profile.nombre?.[0]?.toUpperCase() ?? "?"}
        </div>
        <div className="um-info">
          <div className="um-name">
            {profile.nombre && profile.nombre !== rolLabel ? profile.nombre : rolLabel}
          </div>
          <div className={`um-role ${roleColorClass(rolColor)}`}>
            {rolLabel}
            {variant === "horarios" && profile.programa ? ` · ${profile.programa.replace("PNF ", "")}` : ""}
          </div>
        </div>
        <i
          className={`ti ti-chevron-down um-chevron ${open ? "um-chevron--open" : ""}`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <>
          <div onClick={onClose} className="um-menu-overlay" />
          <div className="um-menu">
            {/* Info del usuario */}
            <div className="um-menu-header">
              <div className="um-menu-name">
                {profile.nombre && profile.nombre !== rolLabel ? profile.nombre : rolLabel}
              </div>
              <div className="um-menu-email">
                {profile.email}
              </div>
              {tiempoSesion && (
                <div className="um-menu-session">
                  <i className="ti ti-clock um-icon-xs" aria-hidden="true" />
                  Sesión activa: {tiempoSesion}
                </div>
              )}
              {sedeNombre && (
                <div className="um-menu-session um-menu-sede">
                  <i className="ti ti-building-community um-icon-xs" aria-hidden="true" />
                  Sede: {sedeNombre}
                </div>
              )}
            </div>

            {/* Fix U-13/ARCH-19 (auditoría 14 de julio): "Cambiar módulo" se
                sacó de este dropdown — ahora es un botón visible en el
                topbar (.topbar-back-btn), unificado con Asistencias. Este
                menú queda dedicado a cuenta/sesión. */}

            {/* Apariencia (claro / oscuro / automático) */}
            <div className="um-theme">
              <div className="um-theme-label" id="um-theme-label">Apariencia</div>
              <div className="um-theme-options" role="radiogroup" aria-labelledby="um-theme-label">
                {OPCIONES_TEMA.map((o, i) => (
                  <button
                    key={o.valor}
                    type="button"
                    role="radio"
                    data-valor={o.valor}
                    aria-checked={preferencia === o.valor}
                    tabIndex={preferencia === o.valor ? 0 : -1}
                    title={o.ayuda}
                    className="um-theme-opt"
                    onClick={() => cambiarTema(o.valor)}
                    onKeyDown={(e) => moverTema(e, i)}
                  >
                    <i className={`ti ${o.icono}`} aria-hidden="true" />
                    {o.texto}
                  </button>
                ))}
              </div>
            </div>

            {/* Cambiar contraseña */}
            <button
              onClick={() => { onCambiarPassword(); onClose(); }}
              className="um-item"
            >
              <i className="ti ti-key um-item-icon" aria-hidden="true" />
              Cambiar contraseña
            </button>

            <div className="um-divider" />

            {/* Cerrar sesión */}
            <button
              onClick={() => { onLogout(); onClose(); }}
              className="um-item um-item--danger"
            >
              <i className="ti ti-logout um-item-icon" aria-hidden="true" />
              Cerrar sesión
            </button>
          </div>
        </>
      )}
    </div>
  );
}

// Fix ARCH-20 (auditoría 12 de julio): PropTypes agregado como contrato de
// props — no cambia comportamiento. `profile` refleja los campos que este
// archivo lee (`nombre`, `email`, `programa`); `sessionStart` puede ser
// `null` (ver comentario de prop original: "Date | null — expuesto por
// useAuth").
UserMenu.propTypes = {
  profile: PropTypes.shape({
    nombre: PropTypes.string,
    email: PropTypes.string,
    programa: PropTypes.string,
  }).isRequired,
  rolLabel: PropTypes.string.isRequired,
  rolColor: PropTypes.string,
  open: PropTypes.bool.isRequired,
  onToggle: PropTypes.func.isRequired,
  onClose: PropTypes.func.isRequired,
  onCambiarPassword: PropTypes.func.isRequired,
  onLogout: PropTypes.func.isRequired,
  sessionStart: PropTypes.instanceOf(Date),
  variant: PropTypes.oneOf(["horarios", "asistencias"]),
};
