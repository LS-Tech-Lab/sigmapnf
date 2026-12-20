/**
 * Reporte mensual de asistencia en el formato oficial de RRHH.
 *
 * Flujo (docs/FLUJO_REPORTE_RRHH.md):
 *   Generar → (el sistema resuelve los códigos solo) → revisar SOLO las
 *   excepciones → Autorizar (huella + bloqueo) → Descargar Excel → Enviado → Confirmado.
 *
 * Nada de estilos inline: el CSP del proyecto es `style-src 'self'`.
 */

import { useState, useEffect, useCallback, useMemo } from "react";
import { DEFAULT_PROGRAMAS } from "../../../constants";
import { useSedeContext } from "../../../context/SedeContext";
import { mensajeAmigable } from "../../../utils/errorMessages";
import { NOMBRES_MES, mesAnterior } from "../../../utils/rrhh/calendario";
import { CODIGOS, normalizarCodigo } from "../../../utils/rrhh/codigos";
import { resumenRevision, mesSinDatos } from "../../../utils/rrhh/resolverCodigos";
import { DIA_LIMITE_ENTREGA, CORREO_RRHH } from "../../../utils/rrhh/instructivo";
import { fechaHoyVE } from "../../../utils/time";
import { etiquetaEstado } from "../../../utils/rrhh/construirLibro";
import * as api from "./api";
import PanelNovedades from "./PanelNovedades";
import PanelPersonalAdmin from "./PanelPersonalAdmin";
import AvisosDispositivo from "./AvisosDispositivo";
import { TIPO_DOCENTE, TIPO_ADMIN, etiquetaTipo, textoChoque } from "../../../utils/rrhh/admin";
import "./index.css";

const BLOQUEADOS = ["AUTORIZADO", "ENVIADO", "CONFIRMADO"];
const msg = (e) => (e?.esRRHH ? e.message : mensajeAmigable(e));
const fmt = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

function claseCelda(c, seleccionada) {
  if (!c || c.codigo === null || c.codigo === undefined) return "rr-cel rr-cel--vacia";
  const base = c.requiereRevision && !c.revisadoPor ? "rr-cel rr-cel--pend"
    : c.revisadoPor ? "rr-cel rr-cel--rev" : "rr-cel rr-cel--auto";
  return seleccionada ? `${base} rr-cel--sel` : base;
}

const fd = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const hayAvisos = (a) => !!(a?.diasSinRegistros?.length || a?.sinCedula?.length || a?.scansHuerfanos?.length || a?.sinHorario?.length || a?.choquesHorario?.length || a?.horarioHeredado?.length);

/** Huecos en los datos de entrada: no son excepciones de una celda, pero invalidan conclusiones. */
function AvisosDatos({ avisos, sinDatos }) {
  if (!hayAvisos(avisos)) return null;
  const { diasSinRegistros = [], totalDiasHabiles = 0, sinCedula = [], scansHuerfanos = [], sinHorario = [], choquesHorario = [], horarioHeredado = [] } = avisos;
  const sinNingunDato = totalDiasHabiles > 0 && diasSinRegistros.length === totalDiasHabiles;
  return (
    <section className="rr-aviso" role="status" aria-label="Avisos sobre los datos">
      <h3><i className="ti ti-alert-triangle" aria-hidden="true" /> Revise estos avisos antes de autorizar</h3>
      {sinDatos && <p><b>Este reporte no está listo y no puede autorizarse:</b> no tiene registros QR, novedades ni códigos cargados en los días hábiles.</p>}
      <ul>
        {diasSinRegistros.length > 0 && (
          <li>
            <b>{sinNingunDato ? "No hay ningún registro QR en este período" : `${diasSinRegistros.length} de ${totalDiasHabiles} días hábiles sin ningún registro QR`}</b>
            {" "}— esos días quedaron <b>en blanco</b>: si nadie escaneó en toda la sede, el sistema no puede saber si hubo clases y no inventa inasistencias.
            {!sinNingunDato && <><br /><small>{diasSinRegistros.map(fd).join(", ")}</small></>}
            <br /><small>Si fueron días de suspensión, regístrelos como día no laborable; si no, complete las celdas a mano.</small>
          </li>
        )}
        {sinCedula.length > 0 && (
          <li><b>{sinCedula.length} docente{sinCedula.length === 1 ? "" : "s"} sin cédula</b> (no pueden marcar por QR, sus días están en blanco): {sinCedula.map(x => x.nombre + (x.sugerida ? ` → sugerida ${x.sugerida.cedula} (${x.sugerida.registros} registro${x.sugerida.registros === 1 ? "" : "s"} QR)` : "")).join("; ")}.
            <br /><small>Vincule la cédula en <b>Docentes → ficha del docente → Cédula</b> y pulse «Regenerar». Las sugeridas salen de lo que la persona tecleó al escanear: confírmelas antes de vincular. Si alguno no es una persona (p. ej. una coordinación), quítelo del horario.</small></li>
        )}
        {scansHuerfanos.length > 0 && (
          <li><b>{scansHuerfanos.length} cédula{scansHuerfanos.length === 1 ? "" : "s"} en registros QR no corresponde{scansHuerfanos.length === 1 ? "" : "n"} a ningún docente</b>: {scansHuerfanos.map(x => `${x.cedula}${x.nombre ? ` (${x.nombre})` : ""} el ${x.dias.map(fd).join(", ")}`).join("; ")}.
            <br /><small>Puede ser un error de tecleo: esa persona figuraría ausente aunque haya venido.</small></li>
        )}
        {sinHorario.length > 0 && (
          <li><b>{sinHorario.length} persona{sinHorario.length === 1 ? "" : "s"} sin horario administrativo</b> en este período (su fila está en blanco): {sinHorario.map(x => x.nombre).join("; ")}.
            <br /><small>Defina su horario en la pestaña «Personal administrativo» y pulse «Regenerar».</small></li>
        )}
        {horarioHeredado.length > 0 && (
          <li><b>{horarioHeredado.length} persona{horarioHeredado.length === 1 ? "" : "s"} con el horario de un trimestre anterior</b>, porque todavía no se le definió el del trimestre en curso: {horarioHeredado.map(x => `${x.nombre} (usa el de ${x.de}; falta el de ${x.para})`).join("; ")}.
            <br /><small>Defina su horario en «Personal administrativo» (o use «Copiar de otro trimestre») y pulse «Regenerar». Es un aviso: no impide autorizar.</small></li>
        )}
        {choquesHorario.length > 0 && (
          <li><b>{choquesHorario.length} choque{choquesHorario.length === 1 ? "" : "s"} entre horario administrativo y clases</b> (es una advertencia: no impide autorizar).
            <ul>{choquesHorario.slice(0, 8).map((c, i) => <li key={i}><small>{textoChoque(c)}</small></li>)}</ul>
            {choquesHorario.length > 8 && <small>…y {choquesHorario.length - 8} más (están en la hoja VERIFICACION del Excel).</small>}</li>
        )}
      </ul>
    </section>
  );
}

function EditorCelda({ fila, dia, celda, bloqueado, guardando, onGuardar, onCerrar }) {
  const [codigo, setCodigo] = useState(celda.codigo ?? "");
  const [nota, setNota] = useState(celda.nota ?? "");
  const cambio = normalizarCodigo(codigo) !== normalizarCodigo(celda.codigoAuto);
  return (
    <section className="rr-editor" aria-label="Revisión de celda">
      <header className="rr-editor-head">
        <strong>{fila.nombre}</strong>
        <span>{fmt(dia.fecha)} · {dia.letra}</span>
        <button type="button" className="rr-link" onClick={onCerrar} aria-label="Cerrar editor"><i className="ti ti-x" aria-hidden="true" /></button>
      </header>
      <p className="rr-editor-auto">
        Automático: <b>{celda.codigoAuto ?? "—"}</b>
        {celda.motivo && <> · <span>{celda.motivo}</span></>}
      </p>
      {celda.revisadoPor && <p className="rr-editor-prev">Revisada por {celda.revisadoPor}{celda.nota ? ` — “${celda.nota}”` : ""}</p>}
      <div className="rr-editor-campos">
        <label className="rr-campo">
          <span>Código final</span>
          <select className="s-select" value={codigo} onChange={e => setCodigo(e.target.value)} disabled={bloqueado || guardando}>
            <option value="">(en blanco)</option>
            {CODIGOS.map(c => <option key={c.codigo} value={c.codigo}>{c.codigo} · {c.nombre}</option>)}
          </select>
        </label>
        <label className="rr-campo rr-campo--grow">
          <span>Nota {cambio ? "(recomendada al corregir)" : "(opcional)"}</span>
          <input className="s-input" type="text" maxLength={500} value={nota} onChange={e => setNota(e.target.value)} disabled={bloqueado || guardando} />
        </label>
      </div>
      <div className="rr-editor-acciones">
        <button type="button" className="ra-btn ra-btn-csv" disabled={bloqueado || guardando}
          onClick={() => onGuardar(codigo || null, nota)}>
          <i className={`ti ${cambio ? "ti-edit" : "ti-check"}`} aria-hidden="true" /> {cambio ? "Guardar corrección" : "Confirmar automático"}
        </button>
        <button type="button" className="ra-btn ra-btn-volver" onClick={onCerrar}>Cancelar</button>
      </div>
    </section>
  );
}

export default function ReporteRRHH({ permisos = {}, showToast }) {
  const { sedeActiva, sedes = [] } = useSedeContext();
  const sedeNombre = sedes.find(s => s.id === sedeActiva)?.nombre || sedeActiva || "";
  const inicial = mesAnterior(fechaHoyVE());

  const [anio, setAnio] = useState(inicial.anio);
  const [mes, setMes] = useState(inicial.mes);
  const restringido = permisos.puedeVerSoloSuPrograma;
  const programas = restringido ? (permisos.programasRestringidos || []) : DEFAULT_PROGRAMAS;
  const [programa, setPrograma] = useState(restringido ? (programas[0] || "") : "");
  const [vista, setVista] = useState("bandeja"); // bandeja | formato | novedades | admin
  const [tipo, setTipo] = useState(TIPO_DOCENTE);  // un archivo para docentes y otro para administrativos
  const [data, setData] = useState(null);        // { reporte, filas, dias } | null
  const [cargando, setCargando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState(null);
  const [sel, setSel] = useState(null);          // { cedula, fecha }
  const [soloPend, setSoloPend] = useState(true);

  const cargar = useCallback(async () => {
    if (!sedeActiva) return;
    setCargando(true); setError(null); setSel(null);
    try { setData(await api.obtenerReporte({ sede: sedeActiva, programa, anio, mes, tipo })); }
    catch (e) { setError(msg(e)); setData(null); }
    finally { setCargando(false); }
  }, [sedeActiva, programa, anio, mes, tipo]);
  useEffect(() => { cargar(); }, [cargar]);

  const accion = async (fn, okMsg) => {
    setOcupado(true); setError(null);
    try { const r = await fn(); if (okMsg) showToast?.(okMsg, "success"); return r; }
    catch (e) { setError(msg(e)); return null; }
    finally { setOcupado(false); }
  };

  const generar = () => accion(async () => {
    const d = await api.generarReporte({ sede: sedeActiva, programa, anio, mes, tipo });
    setData(d); setSel(null);
  }, "Reporte generado.");

  const guardarCelda = (codigo, nota) => accion(async () => {
    await api.revisarCelda({ reporteId: data.reporte.id, cedula: sel.cedula, fecha: sel.fecha, codigo, nota });
    await cargar();
  }, "Celda revisada.");

  const cambiarEstado = (estado, datos) => accion(async () => {
    await api.cambiarEstado({ reporteId: data.reporte.id, estado, datos });
    await cargar();
  }, `Reporte ${etiquetaEstado(estado).toLowerCase()}.`);

  const descargar = () => accion(async () => {
    const feriados = await api.listarFeriados({ anio, mes });
    const { descargarExcelRRHH } = await import("./exportRRHH");
    await descargarExcelRRHH({ reporte: data.reporte, filas: data.filas, dias: data.dias, feriados, sedeNombre });
  });

  const resumen = useMemo(() => (data ? resumenRevision(data.filas) : null), [data]);
  const sinDatos = data ? mesSinDatos(data.filas, data.reporte.advertencias) : false;
  const bloqueado = data ? BLOQUEADOS.includes(data.reporte.estado) : false;

  const excepciones = useMemo(() => {
    if (!data) return [];
    const out = [];
    for (const f of data.filas) for (const d of data.dias) {
      const c = f.celdas[d.fecha];
      if (c?.requiereRevision && (!soloPend || !c.revisadoPor)) out.push({ fila: f, dia: d, celda: c });
    }
    return out;
  }, [data, soloPend]);

  const filaSel = sel && data?.filas.find(f => f.cedula === sel.cedula);
  const diaSel = sel && data?.dias.find(d => d.fecha === sel.fecha);
  const celdaSel = filaSel && diaSel ? filaSel.celdas[diaSel.fecha] : null;

  const anios = [inicial.anio + 1, inicial.anio, inicial.anio - 1, inicial.anio - 2];
  const limite = `${String(DIA_LIMITE_ENTREGA).padStart(2, "0")}/${String(mes === 12 ? 1 : mes + 1).padStart(2, "0")}/${mes === 12 ? anio + 1 : anio}`;

  return (
    <div className="ra-root rr-root">
      <header className="ra-header">
        <div>
          <h2 className="ra-title"><i className="ti ti-file-spreadsheet ra-title-icon" aria-hidden="true" /> Reporte de asistencia para RRHH — {etiquetaTipo(tipo)}</h2>
          <p className="ra-subtitle">Formato oficial «Control de Asistencia». El sistema llena los códigos; usted solo revisa las excepciones.</p>
        </div>
      </header>

      <div className="rr-seg" role="group" aria-label="Tipo de reporte (un archivo por tipo)">
        {[[TIPO_DOCENTE, "ti-school", "Docentes"], [TIPO_ADMIN, "ti-briefcase", "Administrativos"]].map(([id, icon, label]) => (
          <button key={id} type="button" aria-pressed={tipo === id} className={`rr-seg-btn ${tipo === id ? "rr-seg-btn--on" : ""}`}
            onClick={() => { setTipo(id); if (vista === "novedades" || vista === "admin") setVista("bandeja"); }}>
            <i className={`ti ${icon}`} aria-hidden="true" /> {label}
          </button>))}
      </div>

      <div className="ra-filtros">
        <label className="ra-filtro-label"><span className="ra-filtro-label-text">Mes</span>
          <select className="s-select" value={mes} onChange={e => setMes(Number(e.target.value))}>
            {NOMBRES_MES.map((n, i) => <option key={n} value={i + 1}>{n}</option>)}
          </select></label>
        <label className="ra-filtro-label"><span className="ra-filtro-label-text">Año</span>
          <select className="s-select" value={anio} onChange={e => setAnio(Number(e.target.value))}>
            {anios.map(a => <option key={a} value={a}>{a}</option>)}
          </select></label>
        <label className="ra-filtro-label ra-filtro-label--grow"><span className="ra-filtro-label-text">Programa</span>
          <select className="s-select" value={programa} onChange={e => setPrograma(e.target.value)}>
            {!restringido && <option value="">Todos los programas de la sede</option>}
            {programas.map(p => <option key={p} value={p}>{p}</option>)}
          </select></label>
      </div>

      <div className="rr-tabs" role="tablist" aria-label="Secciones del reporte RRHH">
        {[["bandeja", "ti-list-check", "Excepciones"], ["formato", "ti-table", "Vista del formato"],
          ...(permisos.puedeGestionarNovedadesRRHH ? [["novedades", "ti-calendar-event", "Feriados y novedades"]] : []),
          ...((permisos.puedeEditarDocentes || permisos.puedeEditarHorarios) ? [["admin", "ti-users-group", "Personal administrativo"]] : [])]
          .map(([id, icon, label]) => (
            <button key={id} type="button" role="tab" aria-selected={vista === id}
              className={`rr-tab ${vista === id ? "rr-tab--on" : ""}`} onClick={() => setVista(id)}>
              <i className={`ti ${icon}`} aria-hidden="true" /> {label}
            </button>
          ))}
      </div>

      {error && <div className="rr-error" role="alert"><i className="ti ti-alert-triangle" aria-hidden="true" /> {error}</div>}

      {vista === "admin" ? (
        <PanelPersonalAdmin sede={sedeActiva} permisos={permisos} showToast={showToast} onCambio={cargar} />
      ) : vista === "novedades" ? (
        <PanelNovedades sede={sedeActiva} anio={anio} mes={mes} permisos={permisos} showToast={showToast} onCambio={cargar} />
      ) : cargando ? (
        <p className="rr-vacio" aria-busy="true">Cargando…</p>
      ) : !data ? (
        <>
        <div className="rr-vacio">
          <p>Todavía no se ha generado el reporte de <b>{etiquetaTipo(tipo).toLowerCase()}</b> de <b>{NOMBRES_MES[mes - 1]} {anio}</b>.</p>
          <button type="button" className="ra-btn ra-btn-csv" onClick={generar} disabled={ocupado || !sedeActiva}>
            <i className="ti ti-wand" aria-hidden="true" /> {ocupado ? "Generando…" : "Generar reporte"}
          </button>
        </div>
        {vista === "bandeja" && <AvisosDispositivo sede={sedeActiva} anio={anio} mes={mes} />}
        </>
      ) : (
        <>
          <div className="ra-stats-grid" aria-label="Resumen">
            <div className="rr-card"><span className="rr-card-n">{data.filas.length}</span><span>personas</span></div>
            <div className="rr-card"><span className="rr-card-n">{resumen.total ? `${resumen.pctAuto}%` : "—"}</span><span>{resumen.total ? "resuelto solo" : "sin datos que resolver"}</span></div>
            <div className={`rr-card ${resumen.pendientes ? "rr-card--alerta" : "rr-card--ok"}`}><span className="rr-card-n">{resumen.pendientes}</span><span>por revisar</span></div>
            <div className="rr-card"><span className="rr-card-n rr-card-n--txt">{etiquetaEstado(data.reporte.estado)}</span><span>estado</span></div>
          </div>
          <AvisosDatos avisos={data.reporte.advertencias} sinDatos={sinDatos} />
          <p className="rr-plazo">Entrega a RRHH: hasta el <b>{limite}</b> · correo único <b>{CORREO_RRHH}</b></p>

          <div className="ra-header-actions rr-acciones">
            <button type="button" className="ra-btn ra-btn-rango" onClick={generar} disabled={ocupado || bloqueado}
              title={bloqueado ? "Ya autorizado: no puede regenerarse" : "Recalcula con los registros actuales; conserva lo ya revisado"}>
              <i className="ti ti-refresh" aria-hidden="true" /> Regenerar</button>
            <button type="button" className="ra-btn ra-btn-csv" onClick={descargar} disabled={ocupado}>
              <i className="ti ti-download" aria-hidden="true" /> Descargar Excel</button>
            {permisos.puedeAutorizarReporteRRHH && data.reporte.estado === "LISTO" && (
              <button type="button" className="ra-btn ra-btn-pdf" disabled={ocupado} onClick={() => {
                const av = data.reporte.advertencias;
                const aviso = hayAvisos(av)
                  ? `\n\nATENCIÓN — este reporte tiene avisos sobre los datos:\n• ${av.diasSinRegistros?.length || 0} días sin registros QR (en blanco)\n• ${av.sinCedula?.length || 0} docentes sin cédula\n• ${av.scansHuerfanos?.length || 0} cédulas desconocidas en registros\n• ${av.sinHorario?.length || 0} administrativos sin horario definido\n• ${av.horarioHeredado?.length || 0} administrativos con el horario de un trimestre anterior\n• ${av.choquesHorario?.length || 0} choques horario administrativo/clases (solo advertencia)\n\nAl continuar confirma que los revisó.`
                  : "";
                if (window.confirm(`Al autorizar, el reporte queda BLOQUEADO y ya no podrá modificarse.${aviso}\n\n¿Autorizar?`)) {
                  cambiarEstado("AUTORIZADO", hayAvisos(av) ? { reconoce_advertencias: true } : {});
                }
              }}><i className="ti ti-signature" aria-hidden="true" /> Autorizar</button>)}
            {permisos.puedeAutorizarReporteRRHH && data.reporte.estado === "AUTORIZADO" && (
              <button type="button" className="ra-btn ra-btn-rango" disabled={ocupado} onClick={() => cambiarEstado("ENVIADO")}>
                <i className="ti ti-send" aria-hidden="true" /> Marcar como enviado</button>)}
            {permisos.puedeAutorizarReporteRRHH && data.reporte.estado === "ENVIADO" && (
              <button type="button" className="ra-btn ra-btn-rango" disabled={ocupado} onClick={() => cambiarEstado("CONFIRMADO")}>
                <i className="ti ti-circle-check" aria-hidden="true" /> RRHH confirmó recepción</button>)}
          </div>
          {data.reporte.huella && <p className="rr-huella">Huella de verificación (SHA-256): <code>{data.reporte.huella}</code></p>}
          {bloqueado && <p className="rr-bloqueo"><i className="ti ti-lock" aria-hidden="true" /> Reporte autorizado: ya no puede modificarse (instructivo de RRHH).</p>}

          {vista === "bandeja" && (
            <section className="s-card rr-bandeja" aria-label="Excepciones">
              <div className="rr-bandeja-head">
                <h3>Excepciones a revisar</h3>
                <label className="rr-check"><input type="checkbox" checked={soloPend} onChange={e => setSoloPend(e.target.checked)} /> Solo pendientes</label>
              </div>
              {excepciones.length === 0 ? (
                <p className={sinDatos ? "rr-vacio" : "rr-vacio rr-vacio--ok"}><i className={`ti ${sinDatos ? "ti-info-circle" : "ti-circle-check"}`} aria-hidden="true" /> {sinDatos ? "Todavía no hay datos que revisar." : soloPend ? "No queda nada por revisar." : "Este mes no hubo excepciones."}</p>
              ) : (
                <div className="rr-scroll"><table className="rr-tabla">
                  <thead><tr><th className="s-th">Persona</th><th className="s-th">Día</th><th className="s-th">Código</th><th className="s-th">Motivo</th><th className="s-th" /></tr></thead>
                  <tbody>{excepciones.map(({ fila, dia, celda }) => (
                    <tr key={fila.cedula + dia.fecha} className={sel?.cedula === fila.cedula && sel?.fecha === dia.fecha ? "rr-fila--sel" : ""}>
                      <td className="s-td">{fila.nombre}{fila.sinCedula && <span className="rr-sinci">SIN C.I.</span>}{fila.sinHorario && <span className="rr-sinci">SIN HORARIO</span>}</td>
                      <td className="s-td">{fmt(dia.fecha)} {dia.letra}</td>
                      <td className="s-td"><span className={claseCelda(celda)}>{celda.codigo ?? "—"}</span></td>
                      <td className="s-td rr-motivo">{celda.revisadoPor ? <>✔ {celda.revisadoPor}{celda.nota ? ` — ${celda.nota}` : ""}</> : celda.motivo}</td>
                      <td className="s-td"><button type="button" className="rr-link" onClick={() => setSel({ cedula: fila.cedula, fecha: dia.fecha })}>Revisar</button></td>
                    </tr>))}
                  </tbody></table></div>
              )}
            </section>
          )}

          {vista === "bandeja" && <AvisosDispositivo sede={sedeActiva} anio={anio} mes={mes} />}

          {vista === "formato" && (
            <section className="s-card" aria-label="Vista del formato">
              <p className="rr-leyenda">
                <span className="rr-cel rr-cel--auto">N</span> automático · <span className="rr-cel rr-cel--pend">02</span> por revisar ·
                <span className="rr-cel rr-cel--rev">05</span> revisado a mano. Toque una celda para corregirla.
              </p>
              <div className="rr-scroll"><table className="rr-matriz">
                <thead><tr><th className="s-th rr-sticky">Apellidos y nombres</th>
                  {data.dias.map(d => <th key={d.fecha} className="s-th rr-dia" title={d.fecha}><span>{d.letra}</span>{d.dia}</th>)}</tr></thead>
                <tbody>{data.filas.map(f => (
                  <tr key={f.cedula}><th className="s-td rr-sticky rr-nombre" scope="row">{f.nombre}{f.sinCedula && <span className="rr-sinci" title="Sin cédula: no puede marcar por QR">SIN C.I.</span>}{f.sinHorario && <span className="rr-sinci" title="Sin horario administrativo en este período">SIN HORARIO</span>}</th>
                    {data.dias.map(d => { const c = f.celdas[d.fecha]; const s = sel?.cedula === f.cedula && sel?.fecha === d.fecha;
                      return <td key={d.fecha} className="rr-td"><button type="button" className={claseCelda(c, s)} title={c?.motivo || ""}
                        onClick={() => setSel({ cedula: f.cedula, fecha: d.fecha })} aria-label={`${f.nombre} ${fmt(d.fecha)}: ${c?.codigo ?? "en blanco"}`}>{c?.codigo ?? ""}</button></td>; })}
                  </tr>))}</tbody></table></div>
            </section>
          )}

          {celdaSel && (
            <EditorCelda key={sel.cedula + sel.fecha + (celdaSel.revisadoEn || "")} fila={filaSel} dia={diaSel} celda={celdaSel}
              bloqueado={bloqueado} guardando={ocupado} onGuardar={guardarCelda} onCerrar={() => setSel(null)} />
          )}
        </>
      )}
    </div>
  );
}
