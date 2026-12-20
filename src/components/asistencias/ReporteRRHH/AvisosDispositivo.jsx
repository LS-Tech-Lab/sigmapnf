/**
 * Avisos de dispositivo del escaneo QR (migración 0116).
 *
 * Ayudan a detectar que alguien marcó por otra persona: el mismo teléfono con varias cédulas, o una
 * cédula que marca desde un teléfono que nunca había usado. NO cambian ningún código del reporte ni
 * impiden autorizarlo: son una pista para verificar con la persona.
 *
 * Nada de estilos inline: el CSP del proyecto es `style-src 'self'`.
 */

import { useState, useEffect } from "react";
import { mensajeAmigable } from "../../../utils/errorMessages";
import * as api from "./api";

const ETIQUETA_ALERTA = Object.freeze({
  HUELLA_COMPARTIDA: "Dispositivo compartido",
  DISPOSITIVO_NUEVO: "Dispositivo nuevo",
  SIN_HUELLA: "Sin huella",
});

const fmtDia = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const hora = (ts) => (ts ? new Date(ts).toLocaleTimeString("es-VE", { timeZone: "America/Caracas", hour: "2-digit", minute: "2-digit" }) : "");

export default function AvisosDispositivo({ sede, anio, mes }) {
  const [filas, setFilas] = useState(null);   // null = cargando
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!sede) return undefined;
    let vigente = true;
    setFilas(null); setError(null);
    api.listarAlertasDispositivo({ sede, anio, mes })
      .then(r => { if (vigente) setFilas(r); })
      .catch(e => { if (vigente) { setError(mensajeAmigable(e)); setFilas([]); } });
    return () => { vigente = false; };
  }, [sede, anio, mes]);

  if (!sede) return null;

  return (
    <section className="s-card rr-bandeja" aria-label="Avisos de dispositivo">
      <div className="rr-bandeja-head">
        <h3>Avisos de dispositivo al escanear</h3>
      </div>
      <p className="rr-nota">
        Pistas para verificar que cada persona marcó desde su propio teléfono. No cambian los códigos del reporte
        ni impiden autorizarlo; confirme con la persona antes de corregir algo.
      </p>
      {error ? (
        <p className="rr-vacio" role="alert"><i className="ti ti-alert-triangle" aria-hidden="true" /> {error}</p>
      ) : filas === null ? (
        <p className="rr-vacio" aria-busy="true">Cargando…</p>
      ) : filas.length === 0 ? (
        <p className="rr-vacio rr-vacio--ok"><i className="ti ti-circle-check" aria-hidden="true" /> No hay avisos de dispositivo este mes.</p>
      ) : (
        <div className="rr-scroll"><table className="rr-tabla">
          <thead><tr>
            <th className="s-th">Persona</th><th className="s-th">Registro</th>
            <th className="s-th">Aviso</th><th className="s-th">Detalle</th>
          </tr></thead>
          <tbody>{filas.map(f => (
            <tr key={f.id}>
              <td className="s-td">{f.nombre || "—"} <small>({f.cedula})</small></td>
              <td className="s-td">{fmtDia(f.fecha)} {f.tipo === "SALIDA" ? "salida" : "entrada"} {hora(f.hora_registro)}</td>
              <td className="s-td"><span className={`rr-chip ${f.alerta === "HUELLA_COMPARTIDA" ? "rr-chip--alerta" : "rr-chip--gris"}`}>{ETIQUETA_ALERTA[f.alerta] || f.alerta}</span></td>
              <td className="s-td rr-motivo">{f.detalle}</td>
            </tr>))}
          </tbody></table></div>
      )}
    </section>
  );
}
