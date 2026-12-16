// Personal administrativo de la coordinación y su horario por trimestre.
//
// Reglas acordadas: dos bloques fijos (MATUTINO 07:30–13:00 y VESPERTINO 13:00–17:30) por día,
// mostrados en formato de 12 horas (los datos se guardan en 24 h);
// choque con una clase = SOLO ADVERTENCIA; mismos permisos que docentes
// (puedeEditarDocentes → personal · puedeEditarHorarios → horario). Cada toque en la cuadrícula
// se guarda al instante: no hay botón «guardar» que se pueda olvidar al inicio del trimestre.

import { useState, useEffect, useCallback, useMemo } from "react";
import { DEFAULT_PROGRAMAS } from "../../../constants";
import { mensajeAmigable } from "../../../utils/errorMessages";
import { claveCedula } from "../../../utils/rrhh/cedula";
import { BLOQUES_ADMIN, DIAS_ADMIN, detectarChoques, textoChoque, rango12 } from "../../../utils/rrhh/admin";
import { fechaHoyVE } from "../../../utils/time";
import * as api from "./api";

const msg = (e) => (e?.esRRHH ? e.message : mensajeAmigable(e));
// Horario de cada bloque tal como se muestra (12 horas).
const HORA_BLOQUE = {
  MATUTINO: rango12(BLOQUES_ADMIN.MATUTINO.inicio, BLOQUES_ADMIN.MATUTINO.fin),
  VESPERTINO: rango12(BLOQUES_ADMIN.VESPERTINO.inicio, BLOQUES_ADMIN.VESPERTINO.fin),
};
const VACIO = { id: null, cedula: "", nombre: "", cargo: "ASISTENTE ADMINISTRATIVO", condicion: "", programa: "", activo: true };
const DIA_CORTO = { LUNES: "L", MARTES: "M", "MIÉRCOLES": "X", JUEVES: "J", VIERNES: "V" };
const cap = (d) => d.charAt(0) + d.slice(1).toLowerCase();

export default function PanelPersonalAdmin({ sede, permisos = {}, showToast, onCambio }) {
  const puedePersonal = !!permisos.puedeEditarDocentes;
  const puedeHorario = !!permisos.puedeEditarHorarios;

  const [trimestres, setTrimestres] = useState([]);
  const [lapso, setLapso] = useState("");
  const [copiarDe, setCopiarDe] = useState("");
  const [personal, setPersonal] = useState([]);
  const [horarios, setHorarios] = useState([]);
  const [cruce, setCruce] = useState({ admin: [], clases: [] });
  const [form, setForm] = useState(VACIO);
  const [error, setError] = useState(null);
  const [ocupado, setOcupado] = useState(false);

  // ── carga ──
  const cargarBase = useCallback(async () => {
    if (!sede) return;
    try {
      const [t, p] = await Promise.all([api.listarTrimestres(), api.listarPersonalAdmin(sede)]);
      setTrimestres(t); setPersonal(p); setError(null);
      setLapso(actual => {
        if (actual) return actual;
        const hoy = fechaHoyVE();
        return (t.find(x => x.fecha_inicio <= hoy && hoy <= x.fecha_fin) || t[0])?.lapso || "";
      });
    } catch (e) { setError(msg(e)); }
  }, [sede]);
  useEffect(() => { cargarBase(); }, [cargarBase]);

  const cargarLapso = useCallback(async () => {
    if (!sede || !lapso) return;
    try {
      const [h, c] = await Promise.all([api.listarHorariosAdmin(personal.map(p => p.id), lapso), api.obtenerCruce(sede, lapso)]);
      setHorarios(h); setCruce(c || { admin: [], clases: [] });
    } catch (e) { setError(msg(e)); }
  }, [sede, lapso, personal]);
  useEffect(() => { cargarLapso(); }, [cargarLapso]);

  // ── choques: bloques administrativos de quien también da clases, contra esas clases ──
  const choques = useMemo(() => {
    const dobles = new Set((cruce.clases || []).map(c => claveCedula(c.cedula)));
    const porId = new Map(personal.map(p => [p.id, p]));
    const admin = horarios.filter(h => { const p = porId.get(h.personal_id); return p && p.activo && dobles.has(claveCedula(p.cedula)); })
      .map(h => { const p = porId.get(h.personal_id);
        return { cedula: p.cedula, nombre: p.nombre, lapso, dia: h.dia, bloque: h.bloque, hora_inicio: h.hora_inicio, hora_fin: h.hora_fin }; });
    return detectarChoques({ admin, clases: cruce.clases || [] });
  }, [horarios, personal, cruce, lapso]);

  const esDocente = useMemo(() => new Set((cruce.clases || []).map(c => claveCedula(c.cedula))), [cruce]);
  const activos = personal.filter(p => p.activo);
  const activoEn = (pid, dia, bloque) => horarios.some(h => h.personal_id === pid && h.dia === dia && h.bloque === bloque);

  const envolver = async (fn, ok) => {
    setOcupado(true);
    try { await fn(); if (ok) showToast?.(ok, "success"); setError(null); }
    catch (e) { setError(msg(e)); }
    finally { setOcupado(false); }
  };

  const guardarPersona = (ev) => {
    ev.preventDefault();
    return envolver(async () => {
      await api.guardarPersonalAdmin({ ...form, sede });
      setForm(VACIO); await cargarBase(); onCambio?.();
    }, form.id ? "Persona actualizada." : "Persona registrada.");
  };

  const alternarActivo = (p) => envolver(async () => {
    await api.setActivoPersonalAdmin({ id: p.id, activo: !p.activo });   // solo el estado: no revalida la cédula
    await cargarBase(); onCambio?.();
  }, p.activo ? "Persona desactivada." : "Persona activada.");

  const alternarBloque = async (p, dia, bloque) => {
    if (!puedeHorario || ocupado) return;
    const antes = horarios; const activo = !activoEn(p.id, dia, bloque);
    const b = BLOQUES_ADMIN[bloque];
    setHorarios(activo
      ? [...horarios, { personal_id: p.id, dia, bloque, hora_inicio: b.inicio, hora_fin: b.fin }]
      : horarios.filter(h => !(h.personal_id === p.id && h.dia === dia && h.bloque === bloque)));
    try { await api.setBloqueAdmin({ personalId: p.id, lapso, dia, bloque, activo }); setError(null); onCambio?.(); }
    catch (e) { setHorarios(antes); setError(msg(e)); }          // se deshace lo que no se pudo guardar
  };

  const copiar = () => envolver(async () => {
    const n = await api.copiarHorariosAdmin({ personalIds: activos.map(p => p.id), desde: copiarDe, hacia: lapso });
    await cargarLapso(); onCambio?.();
    showToast?.(n ? `Se copiaron ${n} bloques.` : "No había nada nuevo que copiar.", "success");
  });

  const lapsosOrigen = trimestres.filter(t => t.lapso !== lapso);

  return (
    <div className="rr-novedades">
      {error && <div className="rr-error" role="alert"><i className="ti ti-alert-triangle" aria-hidden="true" /> {error}</div>}

      <section className="s-card" aria-labelledby="rr-pa-personal">
        <h3 id="rr-pa-personal">Personal administrativo</h3>
        <p className="rr-nota">Se registran con su cédula. Si la persona también da clases (misma cédula que en Docentes), aparece en <b>ambos</b> archivos de RRHH.</p>
        {puedePersonal && (
          <form className="rr-form" onSubmit={guardarPersona}>
            <label className="rr-campo rr-campo--grow"><span>Apellidos y nombres</span>
              <input className="s-input" required maxLength={120} value={form.nombre} onChange={e => setForm({ ...form, nombre: e.target.value })} /></label>
            <label className="rr-campo"><span>Cédula</span>
              <input className="s-input" required inputMode="numeric" maxLength={15} value={form.cedula} onChange={e => setForm({ ...form, cedula: e.target.value })} placeholder="12345678 (solo números)" /></label>
            <label className="rr-campo rr-campo--grow"><span>Cargo</span>
              <input className="s-input" required maxLength={80} value={form.cargo} onChange={e => setForm({ ...form, cargo: e.target.value })} /></label>
            <label className="rr-campo"><span>Condición</span>
              <select className="s-select" value={form.condicion || ""} onChange={e => setForm({ ...form, condicion: e.target.value })}>
                <option value="">Sin indicar</option><option value="ORDINARIO">ORDINARIO</option><option value="CONTRATADO">CONTRATADO</option></select></label>
            <label className="rr-campo"><span>Programa o dependencia</span>
              <select className="s-select" value={form.programa} onChange={e => setForm({ ...form, programa: e.target.value })}>
                <option value="">Sin programa específico</option>{DEFAULT_PROGRAMAS.map(p => <option key={p} value={p}>{p}</option>)}</select></label>
            <button type="submit" className="ra-btn ra-btn-csv" disabled={ocupado}><i className={`ti ${form.id ? "ti-device-floppy" : "ti-plus"}`} aria-hidden="true" /> {form.id ? "Guardar cambios" : "Agregar"}</button>
            {form.id && <button type="button" className="ra-btn ra-btn-volver" onClick={() => setForm(VACIO)}>Cancelar</button>}
          </form>
        )}
        {personal.length === 0 ? <p className="rr-vacio">Todavía no hay personal administrativo registrado en esta sede.</p> : (
          <div className="rr-scroll"><table className="rr-tabla">
            <caption className="rr-sr">Personal administrativo registrado</caption>
            <thead><tr><th className="s-th">Nombre</th><th className="s-th">Cédula</th><th className="s-th">Cargo</th><th className="s-th">Condición</th><th className="s-th">Programa</th>{puedePersonal && <th className="s-th"><span className="rr-sr">Acciones</span></th>}</tr></thead>
            <tbody>{personal.map(p => (
              <tr key={p.id} className={p.activo ? "" : "rr-fila--inactiva"}>
                <td className="s-td">{p.nombre}
                  {esDocente.has(claveCedula(p.cedula)) && <span className="rr-chip">También docente</span>}
                  {!p.activo && <span className="rr-chip rr-chip--gris">Inactivo</span>}</td>
                <td className="s-td">{p.cedula}</td><td className="s-td">{p.cargo}</td><td className="s-td">{p.condicion || "—"}</td><td className="s-td">{p.programa || "—"}</td>
                {puedePersonal && <td className="s-td">
                  <button type="button" className="rr-link" onClick={() => setForm({ ...p, condicion: p.condicion || "" })} aria-label={`Editar a ${p.nombre}`}>Editar</button>
                  <button type="button" className="rr-link rr-link--peligro" disabled={ocupado} onClick={() => alternarActivo(p)} aria-label={`${p.activo ? "Desactivar" : "Activar"} a ${p.nombre}`}>{p.activo ? "Desactivar" : "Activar"}</button></td>}
              </tr>))}</tbody></table></div>)}
      </section>

      <section className="s-card" aria-labelledby="rr-pa-horario">
        <h3 id="rr-pa-horario">Horario administrativo por trimestre</h3>
        <div className="rr-form">
          <label className="rr-campo"><span>Trimestre</span>
            <select className="s-select" value={lapso} onChange={e => setLapso(e.target.value)}>
              {trimestres.map(t => <option key={t.lapso} value={t.lapso}>{t.lapso}</option>)}</select></label>
          {puedeHorario && lapsosOrigen.length > 0 && <>
            <label className="rr-campo"><span>Copiar horario de</span>
              <select className="s-select" value={copiarDe} onChange={e => setCopiarDe(e.target.value)}>
                <option value="">Seleccione…</option>{lapsosOrigen.map(t => <option key={t.lapso} value={t.lapso}>{t.lapso}</option>)}</select></label>
            <button type="button" className="ra-btn ra-btn-rango" disabled={!copiarDe || ocupado} onClick={copiar}><i className="ti ti-copy" aria-hidden="true" /> Copiar al trimestre {lapso}</button></>}
        </div>
        <p className="rr-nota"><b>M</b> = Matutino {HORA_BLOQUE.MATUTINO} · <b>V</b> = Vespertino {HORA_BLOQUE.VESPERTINO}.
          {puedeHorario ? " Cada toque se guarda al instante." : " Solo lectura: necesita el permiso «Editar horarios»."}</p>

        {choques.length > 0 && (
          <div className="rr-aviso" role="status">
            <h3><i className="ti ti-alert-triangle" aria-hidden="true" /> {choques.length} choque{choques.length === 1 ? "" : "s"} con clases (advertencia, no impide guardar)</h3>
            <ul>{choques.map((c, i) => <li key={i}>{textoChoque(c, "12h")}</li>)}</ul>
          </div>)}

        {activos.length === 0 ? <p className="rr-vacio">Registre personal activo para definir su horario.</p> : (
          <div className="rr-scroll"><table className="rr-tabla rr-hgrid">
            <caption className="rr-sr">Horario administrativo del trimestre {lapso}</caption>
            <thead><tr><th className="s-th">Persona</th>{DIAS_ADMIN.map(d => <th key={d} className="s-th rr-hdia" scope="col"><abbr title={cap(d)}>{DIA_CORTO[d]}</abbr></th>)}</tr></thead>
            <tbody>{activos.map(p => (
              <tr key={p.id}><th className="s-td rr-hnombre" scope="row">{p.nombre}</th>
                {DIAS_ADMIN.map(d => (
                  <td key={d} className="rr-td"><span className="rr-bq-par">
                    {["MATUTINO", "VESPERTINO"].map(b => {
                      const on = activoEn(p.id, d, b);
                      return <button key={b} type="button" className={`rr-bq ${on ? "rr-bq--on" : ""}`} aria-pressed={on} disabled={!puedeHorario || ocupado}
                        title={`${cap(b)}: ${HORA_BLOQUE[b]}`}
                        aria-label={`${p.nombre}, ${cap(d)}, ${b.toLowerCase()}`} onClick={() => alternarBloque(p, d, b)}>{b[0]}</button>;
                    })}</span></td>))}
              </tr>))}</tbody></table></div>)}
      </section>
    </div>
  );
}
