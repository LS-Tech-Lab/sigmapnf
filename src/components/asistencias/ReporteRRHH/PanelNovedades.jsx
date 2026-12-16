// Feriados y novedades: lo único que el escaneo QR no puede saber y que el
// sistema necesita para resolver solo los códigos 06–22. Se alimenta a medida
// que ocurre (un reposo, unas vacaciones) y no cuando se arma el reporte.

import { useState, useEffect, useCallback } from "react";
import { mensajeAmigable } from "../../../utils/errorMessages";
import { CODIGOS, CODIGOS_FERIADO, CODIGOS_NOVEDAD, infoCodigo } from "../../../utils/rrhh/codigos";
import { rangoDelMes } from "../../../utils/rrhh/calendario";
import { claveCedula } from "../../../utils/rrhh/cedula";
import * as api from "./api";

const fmt = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
// Quién es la persona, para distinguir en la lista a docentes, administrativos y a quien es ambos.
const ROL_TXT = (roles) => roles.length > 1 ? " · docente y administrativo" : roles[0] === "ADMINISTRATIVO" ? " · administrativo" : " · docente";

export default function PanelNovedades({ sede, anio, mes, permisos, showToast, onCambio }) {
  const [feriados, setFeriados] = useState([]);
  const [novedades, setNovedades] = useState([]);
  const [personas, setPersonas] = useState([]);
  const [error, setError] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const { desde, hasta } = rangoDelMes(anio, mes);
  const [nov, setNov] = useState({ cedula: "", desde, hasta: desde, codigo: "20", nota: "", ambito: "TODOS" });
  const [fer, setFer] = useState({ fecha: desde, codigo: "09", nombre: "", todas: true });
  const puedeTodas = !!permisos.puedeVerTodasLasSedes;

  const cargar = useCallback(async () => {
    if (!sede) return;
    try {
      const [f, n, d] = await Promise.all([api.listarFeriados({ anio, mes }), api.listarNovedades({ sede, anio, mes }), api.listarPersonasParaNovedades(sede)]);
      setFeriados(f); setNovedades(n); setPersonas(d); setError(null);
    } catch (e) { setError(mensajeAmigable(e)); }
  }, [sede, anio, mes]);
  useEffect(() => { cargar(); }, [cargar]);
  useEffect(() => { setNov(n => ({ ...n, desde, hasta: desde })); setFer(f => ({ ...f, fecha: desde })); }, [desde]);

  const run = async (fn, ok) => {
    setOcupado(true);
    try { await fn(); showToast?.(ok, "success"); await cargar(); onCambio?.(); setError(null); }
    catch (e) { setError(mensajeAmigable(e)); }
    finally { setOcupado(false); }
  };
  const nombreDe = (ced) => personas.find(p => claveCedula(p.cedula) === claveCedula(ced))?.nombre || ced;

  return (
    <div className="rr-novedades">
      {error && <div className="rr-error" role="alert">{error}</div>}
      <p className="rr-nota">Los cambios se aplican al <b>regenerar</b> el reporte. Un reporte ya autorizado no se modifica.</p>

      <section className="s-card">
        <h3>Novedades del mes</h3>
        <form className="rr-form" onSubmit={e => { e.preventDefault();
          run(() => api.crearNovedad({ sede, cedula: nov.cedula, desde: nov.desde, hasta: nov.hasta, codigo: nov.codigo, nota: nov.nota, ambito: nov.ambito }), "Novedad registrada."); }}>
          <label className="rr-campo rr-campo--grow"><span>Persona</span>
            <select className="s-select" required value={nov.cedula} onChange={e => setNov({ ...nov, cedula: e.target.value })}>
              <option value="">Seleccione…</option>{personas.filter(p => p.activo).map(p => <option key={p.cedula} value={p.cedula}>{p.nombre} ({p.cedula}){ROL_TXT(p.roles)}</option>)}
            </select></label>
          <label className="rr-campo"><span>Tipo</span>
            <select className="s-select" value={nov.codigo} onChange={e => setNov({ ...nov, codigo: e.target.value })}>
              {CODIGOS_NOVEDAD.map(c => <option key={c} value={c}>{c} · {infoCodigo(c).nombre}</option>)}</select></label>
          <label className="rr-campo"><span>Aplica a</span>
            <select className="s-select" value={nov.ambito} onChange={e => setNov({ ...nov, ambito: e.target.value })}>
              {Object.entries(api.AMBITOS_NOVEDAD).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label className="rr-campo"><span>Desde</span><input className="s-input" type="date" required value={nov.desde} onChange={e => setNov({ ...nov, desde: e.target.value, hasta: nov.hasta < e.target.value ? e.target.value : nov.hasta })} /></label>
          <label className="rr-campo"><span>Hasta</span><input className="s-input" type="date" required min={nov.desde} value={nov.hasta} onChange={e => setNov({ ...nov, hasta: e.target.value })} /></label>
          <label className="rr-campo rr-campo--grow"><span>Nota / soporte</span><input className="s-input" type="text" maxLength={300} value={nov.nota} onChange={e => setNov({ ...nov, nota: e.target.value })} placeholder="Ej.: reposo N° 1234, constancia adjunta" /></label>
          <button type="submit" className="ra-btn ra-btn-csv" disabled={ocupado || !nov.cedula}><i className="ti ti-plus" aria-hidden="true" /> Agregar</button>
        </form>
        {novedades.length === 0 ? <p className="rr-vacio">Sin novedades registradas para este mes.</p> : (
          <div className="rr-scroll"><table className="rr-tabla"><thead><tr><th className="s-th">Persona</th><th className="s-th">Período</th><th className="s-th">Tipo</th><th className="s-th">Aplica a</th><th className="s-th">Nota</th><th className="s-th" /></tr></thead>
            <tbody>{novedades.map(n => (<tr key={n.id}><td className="s-td">{nombreDe(n.cedula)}</td>
              <td className="s-td">{fmt(n.fecha_desde)} – {fmt(n.fecha_hasta)}</td><td className="s-td">{n.codigo} · {infoCodigo(n.codigo)?.nombre}</td><td className="s-td">{api.AMBITO_CORTO[n.ambito] || api.AMBITO_CORTO.TODOS}</td><td className="s-td rr-motivo">{n.nota}</td>
              <td className="s-td"><button type="button" className="rr-link rr-link--peligro" disabled={ocupado} onClick={() => run(() => api.borrarNovedad(n.id), "Novedad eliminada.")}>Eliminar</button></td></tr>))}</tbody></table></div>)}
      </section>

      <section className="s-card">
        <h3>Días no laborables del mes</h3>
        <form className="rr-form" onSubmit={e => { e.preventDefault();
          run(() => api.crearFeriado({ fecha: fer.fecha, codigo: fer.codigo, nombre: fer.nombre, sedeId: fer.todas && puedeTodas ? null : sede }), "Día no laborable agregado."); }}>
          <label className="rr-campo"><span>Fecha</span><input className="s-input" type="date" required min={desde} max={hasta} value={fer.fecha} onChange={e => setFer({ ...fer, fecha: e.target.value })} /></label>
          <label className="rr-campo"><span>Tipo</span>
            <select className="s-select" value={fer.codigo} onChange={e => setFer({ ...fer, codigo: e.target.value })}>
              {CODIGOS.filter(c => CODIGOS_FERIADO.includes(c.codigo)).map(c => <option key={c.codigo} value={c.codigo}>{c.codigo} · {c.nombre}</option>)}</select></label>
          <label className="rr-campo rr-campo--grow"><span>Nombre</span><input className="s-input" type="text" required maxLength={120} value={fer.nombre} onChange={e => setFer({ ...fer, nombre: e.target.value })} placeholder="Ej.: Día de la UNERMB" /></label>
          {puedeTodas && <label className="rr-check"><input type="checkbox" checked={fer.todas} onChange={e => setFer({ ...fer, todas: e.target.checked })} /> Todas las sedes</label>}
          <button type="submit" className="ra-btn ra-btn-csv" disabled={ocupado}><i className="ti ti-plus" aria-hidden="true" /> Agregar</button>
        </form>
        {feriados.length === 0 ? <p className="rr-vacio">Sin días no laborables este mes.</p> : (
          <ul className="rr-lista">{feriados.map(f => (<li key={f.id}><span><b>{fmt(f.fecha)}</b> · {f.nombre} ({f.codigo}){f.sede_id ? ` · solo ${f.sede_id}` : ""}</span>
            <button type="button" className="rr-link rr-link--peligro" disabled={ocupado} onClick={() => run(() => api.borrarFeriado(f.id), "Eliminado.")}>Eliminar</button></li>))}</ul>)}
      </section>
    </div>
  );
}
