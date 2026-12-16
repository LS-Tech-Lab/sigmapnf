-- ============================================================================
-- 0112_rrhh_admin_horario_entre_trimestres.sql
-- ============================================================================
-- El personal administrativo SIGUE laborando cuando termina el trimestre de clases,
-- pero su horario (horarios_admin) se define por trimestre. _rrhh_datos_base solo
-- devolvía los horarios y las fechas de los trimestres que se SOLAPAN con el mes, así que:
--   · del 12/12/2026 en adelante (cerró 3-2026) el reporte no tenía bloques que evaluar,
--   · y un mes entero entre trimestres (p. ej. enero) llegaba sin ningún horario.
--
-- Ahora la rama ADMINISTRATIVO devuelve los horarios y las fechas de TODOS los trimestres
-- que ya habían empezado al final del mes. El cliente (utils/rrhh/admin.js) elige para cada
-- fecha el trimestre que la cubre o, entre trimestres, el último iniciado; y si a una persona
-- todavía no se le definió el horario de un trimestre nuevo, usa el último que sí tenía y lo
-- señala en los avisos del reporte («horario heredado»).
--
-- Solo cambia la rama ADMINISTRATIVO. La rama DOCENTE y _rrhh_cruce (choques dentro de cada
-- trimestre) quedan exactamente igual. No modifica datos. El volumen es mínimo: unas decenas
-- de filas de horarios_admin por trimestre y pocos trimestres por año.
--
-- Rollback: volver a aplicar la definición de _rrhh_datos_base de 0109_rrhh_personal_administrativo.sql.
-- ============================================================================

CREATE OR REPLACE FUNCTION public._rrhh_datos_base(p_sede text, p_programa text, p_anio integer, p_mes integer, p_tipo text DEFAULT 'DOCENTE'::text)
 RETURNS json
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_desde DATE := make_date(p_anio, p_mes, 1);
  v_hasta DATE := (make_date(p_anio, p_mes, 1) + INTERVAL '1 month - 1 day')::date;
  v_lapsos TEXT[];
  v_lapsos_admin TEXT[];
  v_conocidas JSON;
BEGIN
  IF p_tipo NOT IN ('DOCENTE', 'ADMINISTRATIVO') THEN
    RAISE EXCEPTION 'Tipo de reporte no válido: %', p_tipo;
  END IF;
  v_lapsos := ARRAY(SELECT t.lapso FROM trimestres t WHERE t.fecha_inicio <= v_hasta AND t.fecha_fin >= v_desde);
  -- Administrativos: todos los trimestres ya iniciados al terminar el mes (el horario sigue rigiendo entre trimestres).
  v_lapsos_admin := ARRAY(SELECT t.lapso FROM trimestres t WHERE t.fecha_inicio <= v_hasta);

  -- Cédulas de TODAS las personas conocidas (docentes + administrativos): un registro QR de
  -- cualquiera de los dos roles NO es «cédula desconocida» en ninguno de los dos reportes.
  v_conocidas := (SELECT COALESCE(json_agg(DISTINCT c), '[]'::json) FROM (
                    SELECT cedula AS c FROM docentes WHERE sede_id = p_sede AND NULLIF(btrim(cedula), '') IS NOT NULL
                    UNION SELECT cedula FROM personal_admin WHERE sede_id = p_sede) x);

  IF p_tipo = 'ADMINISTRATIVO' THEN
    RETURN json_build_object(
      'tipo', 'ADMINISTRATIVO',
      'trimestres', (
        SELECT COALESCE(json_agg(json_build_object('lapso', t.lapso, 'fecha_inicio', t.fecha_inicio, 'fecha_fin', t.fecha_fin)), '[]'::json)
        FROM trimestres t WHERE t.fecha_inicio <= v_hasta),
      'personal', (
        SELECT COALESCE(json_agg(json_build_object('id', pa.id, 'cedula', pa.cedula, 'nombre', upper(pa.nombre),
                 'cargo', pa.cargo, 'condicion', pa.condicion, 'programa', pa.programa)), '[]'::json)
        FROM personal_admin pa WHERE pa.sede_id = p_sede AND pa.activo AND (p_programa = '' OR pa.programa = p_programa)),
      'bloques_admin', (
        SELECT COALESCE(json_agg(json_build_object('personal_id', h.personal_id, 'lapso', h.lapso, 'dia', h.dia, 'bloque', h.bloque,
                 'hora_inicio', to_char(h.hora_inicio, 'HH24:MI'), 'hora_fin', to_char(h.hora_fin, 'HH24:MI'))), '[]'::json)
        FROM horarios_admin h JOIN personal_admin pa ON pa.id = h.personal_id
        WHERE pa.sede_id = p_sede AND pa.activo AND (p_programa = '' OR pa.programa = p_programa) AND h.lapso = ANY(v_lapsos_admin)),
      'asistencias', (
        SELECT COALESCE(json_agg(json_build_object('cedula_docente', a.cedula_docente, 'nombre_docente', a.nombre_docente,
                                                   'fecha', a.fecha, 'tipo', a.tipo, 'hora_registro', a.hora_registro)), '[]'::json)
        FROM asistencias_diarias a WHERE a.sede_id = p_sede AND a.fecha BETWEEN v_desde AND v_hasta),
      'feriados', (
        SELECT COALESCE(json_agg(json_build_object('fecha', f.fecha, 'codigo', f.codigo, 'nombre', f.nombre)), '[]'::json)
        FROM feriados_rrhh f WHERE f.fecha BETWEEN v_desde AND v_hasta AND (f.sede_id IS NULL OR f.sede_id = p_sede)),
      'novedades', (
        SELECT COALESCE(json_agg(json_build_object('cedula', n.cedula, 'fecha_desde', n.fecha_desde, 'fecha_hasta', n.fecha_hasta, 'codigo', n.codigo, 'nota', n.nota)), '[]'::json)
        FROM novedades_rrhh n WHERE n.sede_id = p_sede AND n.ambito IN ('TODOS', 'ADMINISTRATIVO')
          AND n.fecha_desde <= v_hasta AND n.fecha_hasta >= v_desde),
      'cedulas_conocidas', v_conocidas,
      'cruce', _rrhh_cruce(p_sede, v_lapsos)
    );
  END IF;

  RETURN json_build_object(
    'tipo', 'DOCENTE',
    'trimestres', (
      SELECT COALESCE(json_agg(json_build_object('lapso', t.lapso, 'fecha_inicio', t.fecha_inicio, 'fecha_fin', t.fecha_fin)), '[]'::json)
      FROM trimestres t WHERE t.fecha_inicio <= v_hasta AND t.fecha_fin >= v_desde),
    'horarios', (
      SELECT COALESCE(json_agg(json_build_object('docente_id', h.docente_id, 'dia', h.dia, 'hora', h.hora, 'lapso', h.lapso)), '[]'::json)
      FROM horarios h
      WHERE h.sede_id = p_sede AND h.docente_id IS NOT NULL
        AND (p_programa = '' OR h.programa = p_programa)
        AND h.lapso = ANY(v_lapsos)),
    'docentes', (
      SELECT COALESCE(json_agg(json_build_object(
               'id', d.id,
               'cedula', COALESCE(NULLIF(btrim(d.cedula), ''), 'SIN-CI-' || d.id),
               'sin_cedula', (NULLIF(btrim(d.cedula), '') IS NULL),
               'nombre', upper(COALESCE(d.nombre_display, d.nombre_raw)),
               'cargo', d.cargo, 'condicion', d.condicion)), '[]'::json)
      FROM docentes d WHERE d.sede_id = p_sede),
    'sugerencias_cedula', (
      SELECT COALESCE(json_agg(json_build_object('docente_id', x.id, 'cedula', x.ced, 'registros', x.n)), '[]'::json)
      FROM (
        SELECT d.id, min(a.cedula_docente) AS ced, count(*) AS n
        FROM docentes d
        JOIN asistencias_diarias a ON a.sede_id = d.sede_id
             AND lower(btrim(a.nombre_docente)) = lower(btrim(d.nombre_raw))
        WHERE d.sede_id = p_sede AND NULLIF(btrim(d.cedula), '') IS NULL
          AND NOT EXISTS (SELECT 1 FROM docentes d2 WHERE d2.sede_id = d.sede_id AND d2.cedula = a.cedula_docente)
        GROUP BY d.id
        HAVING count(DISTINCT a.cedula_docente) = 1
      ) x),
    'asistencias', (
      SELECT COALESCE(json_agg(json_build_object('cedula_docente', a.cedula_docente, 'nombre_docente', a.nombre_docente,
                                                 'fecha', a.fecha, 'tipo', a.tipo, 'hora_registro', a.hora_registro)), '[]'::json)
      FROM asistencias_diarias a WHERE a.sede_id = p_sede AND a.fecha BETWEEN v_desde AND v_hasta),
    'feriados', (
      SELECT COALESCE(json_agg(json_build_object('fecha', f.fecha, 'codigo', f.codigo, 'nombre', f.nombre)), '[]'::json)
      FROM feriados_rrhh f WHERE f.fecha BETWEEN v_desde AND v_hasta AND (f.sede_id IS NULL OR f.sede_id = p_sede)),
    'novedades', (
      SELECT COALESCE(json_agg(json_build_object('cedula', n.cedula, 'fecha_desde', n.fecha_desde, 'fecha_hasta', n.fecha_hasta, 'codigo', n.codigo, 'nota', n.nota)), '[]'::json)
      FROM novedades_rrhh n WHERE n.sede_id = p_sede AND n.ambito IN ('TODOS', 'DOCENTE')
        AND n.fecha_desde <= v_hasta AND n.fecha_hasta >= v_desde),
    'cedulas_conocidas', v_conocidas,
    'cruce', _rrhh_cruce(p_sede, v_lapsos)
  );
END;
$function$;
