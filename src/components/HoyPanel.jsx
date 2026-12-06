import React, { useEffect, useMemo, useState } from "react";
import { trayectoClass } from "../constants";
import { ahoraVE, clasesDeHoy, claveDocente, claveMateria } from "../utils/clasesHoy";
import "./HoyPanel.css";

// Inicio del Resumen: responde "¿qué está pasando hoy?" antes que cualquier
// estadística. Las clases se agrupan por estado (en curso / por empezar /
// terminadas) en hora de Venezuela y se refrescan cada minuto.
const MAX_VISIBLES = 8;
const DIA_TXT = { LUNES: "lunes", MARTES: "martes", "MIÉRCOLES": "miércoles", JUEVES: "jueves", VIERNES: "viernes" };
const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

function tituloFecha(fecha) {
  const t = new Intl.DateTimeFormat("es-VE", {
    timeZone: "America/Caracas", weekday: "long", day: "numeric", month: "long",
  }).format(fecha).replace(",", "");
  return t.charAt(0).toUpperCase() + t.slice(1);
}

function Fila({ c, estado, getDocName, getMateriaName }) {
  const kMateria = claveMateria(c);
  const kDocente = claveDocente(c);
  const materia = kMateria ? getMateriaName(kMateria) : String(c.clase || "Clase sin nombre").split("\n")[0];
  const docente = kDocente ? getDocName(kDocente) : "Docente sin asignar";
  // `seccion` viene del encabezado de la hoja; si esa celda estaba vacía, el nombre de la hoja (`sheet`) la identifica.
  const seccion = String(c.seccion || c.sheet || "").trim();
  return (
    <li className={`hoy-row hoy-row--${estado}`}>
      <div className="hoy-time">
        <span className="hoy-time-start">{c.inicioTxt || c.hora || "Sin hora"}</span>
        {c.finTxt && <span className="hoy-time-end">{c.finTxt}</span>}
      </div>
      <div className="hoy-main">
        <div className="hoy-materia">{materia}</div>
        <div className="hoy-meta">
          <span>{docente}</span>
          {c.aula && (
            <span className="hoy-aula">
              <i className="ti ti-door" aria-hidden="true" />
              <span className="sr-only">Aula </span>{c.aula}
            </span>
          )}
        </div>
      </div>
      <div className="hoy-where">
        {estado === "en-curso" && <span className="hoy-chip">En curso</span>}
        <span className={`rv-trayecto-badge ${trayectoClass(c.trayecto)}`}>{c.trayecto}</span>
        {seccion && <span className="hoy-seccion">Sección {seccion}</span>}
      </div>
    </li>
  );
}

export default function HoyPanel({ data, getDocName, getMateriaName, onGoToHorarios, ahora }) {
  const [reloj, setReloj] = useState(() => ahora || new Date());
  useEffect(() => {
    if (ahora) { setReloj(ahora); return undefined; }
    const id = setInterval(() => setReloj(new Date()), 60000);
    return () => clearInterval(id);
  }, [ahora]);

  const { dia, minutos } = ahoraVE(reloj);
  const r = useMemo(() => clasesDeHoy(data, { dia, minutos }), [data, dia, minutos]);
  if (!data || data.length === 0) return null;

  const props = { getDocName, getMateriaName };
  const visibles = r.siguientes.slice(0, MAX_VISIBLES);
  const restantes = r.siguientes.slice(MAX_VISIBLES);
  const todoTermino = r.total > 0 && r.enCurso.length === 0 && r.siguientes.length === 0;

  let resumen;
  if (r.total === 0) {
    resumen = r.proximoDia
      ? `Hoy no hay clases programadas. La próxima jornada es el ${DIA_TXT[r.proximoDia.dia] || r.proximoDia.dia.toLowerCase()}, con ${plural(r.proximoDia.total, "clase", "clases")}.`
      : "Hoy no hay clases programadas.";
  } else if (todoTermino) {
    resumen = `Las ${plural(r.total, "clase", "clases")} de hoy ya terminaron.`;
  } else {
    resumen = `${plural(r.total, "clase", "clases")} hoy${r.enCurso.length ? `, ${r.enCurso.length} en curso ahora` : ""}.`;
  }

  return (
    <section className="s-card hoy" aria-labelledby="hoy-titulo">
      <header className="hoy-head">
        <div>
          <h2 id="hoy-titulo" className="hoy-title">Hoy, {tituloFecha(reloj).toLowerCase()}</h2>
          <p className="hoy-sub">{resumen}</p>
        </div>
        {onGoToHorarios && (
          <button type="button" className="hoy-link" onClick={onGoToHorarios}>
            Ver todos los horarios <i className="ti ti-arrow-right" aria-hidden="true" />
          </button>
        )}
      </header>

      {r.enCurso.length > 0 && (
        <>
          <h3 className="hoy-group">En curso ahora</h3>
          <ul className="hoy-list">
            {r.enCurso.map((c, i) => <Fila key={`e${i}`} c={c} estado="en-curso" {...props} />)}
          </ul>
        </>
      )}

      {r.siguientes.length > 0 && (
        <>
          <h3 className="hoy-group">{r.enCurso.length ? "Más tarde hoy" : "Por empezar"}</h3>
          <ul className="hoy-list">
            {visibles.map((c, i) => <Fila key={`s${i}`} c={c} estado="siguiente" {...props} />)}
          </ul>
          {restantes.length > 0 && (
            <details className="hoy-more">
              <summary>Ver {restantes.length} más</summary>
              <ul className="hoy-list">
                {restantes.map((c, i) => <Fila key={`r${i}`} c={c} estado="siguiente" {...props} />)}
              </ul>
            </details>
          )}
        </>
      )}

      {r.terminadas.length > 0 && (
        <details className="hoy-more">
          <summary>Ya terminaron ({r.terminadas.length})</summary>
          <ul className="hoy-list">
            {r.terminadas.map((c, i) => <Fila key={`t${i}`} c={c} estado="terminada" {...props} />)}
          </ul>
        </details>
      )}
    </section>
  );
}
