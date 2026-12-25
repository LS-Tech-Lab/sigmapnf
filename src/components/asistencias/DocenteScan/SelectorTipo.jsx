import Shell from "./Shell";
import "./DocenteScan.css";

const OPCIONES = {
  ENTRADA: { icono: "ti-login", texto: "Marcar Entrada" },
  SALIDA:  { icono: "ti-logout", texto: "Marcar Salida" },
};

/**
 * UX-72: la marca probable va primero y como botón principal (posición serial + efecto por defecto), pero
 * las dos opciones siguen siempre disponibles. `sugerido` lo calcula `sugerirTipo` a partir de la última
 * marca de hoy en este dispositivo.
 */
function SelectorTipo({ onElegir, sugerido = "ENTRADA" }) {
  const principal = sugerido === "SALIDA" ? "SALIDA" : "ENTRADA";
  const otra = principal === "ENTRADA" ? "SALIDA" : "ENTRADA";

  return (
    <Shell>
      <div className="scan-selector-header">
        <div className="scan-selector-icon-wrap">
          <i className="ti ti-qrcode scan-selector-icon" aria-hidden="true" />
        </div>
        <h1 className="scan-selector-title">
          Control de Asistencia
        </h1>
        <p className="scan-selector-subtitle">
          ¿Qué deseas registrar?
        </p>
      </div>

      <button
        onClick={() => onElegir(principal)}
        className="scan-btn-primary"
      >
        <i className={`ti ${OPCIONES[principal].icono} scan-selector-btn-icon`} aria-hidden="true" />
        {OPCIONES[principal].texto}
      </button>

      <button
        onClick={() => onElegir(otra)}
        className="scan-btn-secondary"
      >
        <i className={`ti ${OPCIONES[otra].icono} scan-selector-btn-icon`} aria-hidden="true" />
        {OPCIONES[otra].texto}
      </button>

      <p className="scan-selector-footer-hint">
        {principal === "SALIDA"
          ? "Hoy ya marcaste tu entrada desde este dispositivo: lo habitual ahora es marcar la salida."
          : "Debes marcar tu entrada antes de poder marcar la salida."}
      </p>
    </Shell>
  );
}

export default SelectorTipo;
