import { useState, useEffect } from "react";
import { supabase } from "../../../lib/supabase";

function AlertaSinVincular({ cedulasPresentes, loading, sedeActiva = null }) {
  const [sinVincular, setSinVincular] = useState([]);

  useEffect(() => {
    if (loading || cedulasPresentes.size === 0) { setSinVincular([]); return; }
    let vigente = true;
    const cargar = async () => {
      const cedulas = [...cedulasPresentes];
      let resultado = null;
      // RRHH-3 (0113): una cédula está "vinculada" si es de un docente O de personal administrativo
      // de la sede. Lo resuelve el servidor (el personal administrativo no es legible por todos los
      // roles que ven este reporte y la comparación usa la misma normalización que RRHH).
      if (sedeActiva) {
        const { data, error } = await supabase.rpc("cedulas_sin_vincular", { p_sede: sedeActiva, p_cedulas: cedulas });
        if (!error && Array.isArray(data)) resultado = data;
      }
      if (resultado === null) {
        // Respaldo (sin sede activa o si la función no responde): comportamiento anterior, solo docentes.
        // SEDE-16: el catálogo de docentes es independiente por sede (0061) --
        // sin este filtro, una cédula "sin vincular" en la sede activa podía
        // darse por vinculada si esa misma cédula existía en OTRA sede.
        let query = supabase.from("docentes").select("cedula").in("cedula", cedulas);
        if (sedeActiva) query = query.eq("sede_id", sedeActiva);
        const { data } = await query;
        const vinculadas = new Set((data || []).map(d => d.cedula));
        resultado = cedulas.filter(c => !vinculadas.has(c));
      }
      if (vigente) setSinVincular(resultado);
    };
    cargar();
    return () => { vigente = false; };
  }, [cedulasPresentes, loading, sedeActiva]);

  if (sinVincular.length === 0) return null;

  return (
    <div className="asv-box">
      <i className="ti ti-alert-triangle asv-icon" aria-hidden="true" />
      <div>
        <div className="asv-title">
          {sinVincular.length} cédula{sinVincular.length > 1 ? "s" : ""} sin vincular al sistema de horarios
        </div>
        <div className="asv-desc">
          Las siguientes cédulas marcaron asistencia pero no coinciden con ningún docente ni con el personal administrativo registrado.
          Si es un docente, ve a <strong>Docentes</strong> y asigna manualmente la cédula; si es personal administrativo, regístralo en
          <strong>Reporte RRHH → Personal administrativo</strong>. Puede ser también un error de tecleo al escanear.
        </div>
        <div className="asv-chips">
          {sinVincular.map(c => (
            <span key={c} className="asv-chip">
              {c}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

export default AlertaSinVincular;
