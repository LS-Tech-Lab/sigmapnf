-- ============================================================================
-- 0108_rrhh_sugerencia_de_cedula.sql
-- ============================================================================
-- RRHH-1c: el aviso «docentes sin cédula» del reporte sugiere la cédula cuando los
-- registros QR ya la contienen, para vincularla en un paso desde Docentes.
--
-- Origen: auditoría de noviembre 2026. Varias fichas (creadas desde el horario, solo con
-- nombre) nunca se vincularon aunque la persona ya había escaneado con su cédula; el reporte
-- solo decía «sin cédula» sin indicar cuál era. Escanear no completa la ficha (por diseño:
-- lo tecleado es autodeclarado), así que la vinculación sigue siendo manual y esto solo SUGIERE.
--
-- Solo cambia _rrhh_datos_base (misma firma, misma seguridad). Compatible hacia atrás:
-- el cliente anterior ignora la clave nueva.
-- ============================================================================

CREATE OR REPLACE FUNCTION public._rrhh_datos_base(p_sede TEXT, p_programa TEXT, p_anio INT, p_mes INT)
RETURNS JSON
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_desde DATE := make_date(p_anio, p_mes, 1);
  v_hasta DATE := (make_date(p_anio, p_mes, 1) + INTERVAL '1 month - 1 day')::date;
BEGIN
  RETURN json_build_object(
    'trimestres', (
      SELECT COALESCE(json_agg(json_build_object('lapso', t.lapso, 'fecha_inicio', t.fecha_inicio, 'fecha_fin', t.fecha_fin)), '[]'::json)
      FROM trimestres t WHERE t.fecha_inicio <= v_hasta AND t.fecha_fin >= v_desde),
    'horarios', (
      SELECT COALESCE(json_agg(json_build_object('docente_id', h.docente_id, 'dia', h.dia, 'hora', h.hora, 'lapso', h.lapso)), '[]'::json)
      FROM horarios h
      WHERE h.sede_id = p_sede AND h.docente_id IS NOT NULL
        AND (p_programa = '' OR h.programa = p_programa)
        AND h.lapso IN (SELECT t.lapso FROM trimestres t WHERE t.fecha_inicio <= v_hasta AND t.fecha_fin >= v_desde)),
    -- Sin cédula → clave sustituta 'SIN-CI-<id>' + sin_cedula=true. Antes se filtraban (cedula IS NOT NULL)
    -- y el reporte quedaba incompleto sin avisar.
    'docentes', (
      SELECT COALESCE(json_agg(json_build_object(
               'id', d.id,
               'cedula', COALESCE(NULLIF(btrim(d.cedula), ''), 'SIN-CI-' || d.id),
               'sin_cedula', (NULLIF(btrim(d.cedula), '') IS NULL),
               'nombre', upper(COALESCE(d.nombre_display, d.nombre_raw)),
               'cargo', d.cargo, 'condicion', d.condicion)), '[]'::json)
      FROM docentes d WHERE d.sede_id = p_sede),
    -- Sugerencia de cédula para fichas que no la tienen: si TODOS los registros QR cuyo nombre
    -- coincide exactamente (sin mayúsculas ni espacios, mismo criterio que docentes_con_cedula)
    -- usan una única cédula, y esa cédula no es de otro docente, se propone. NUNCA se vincula sola:
    -- lo tecleado al escanear puede tener errores y la decisión es de una persona.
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
    -- Las asistencias NO se filtran por programa: un docente que escaneó ese día está presente
    -- aunque lo haya hecho en otro PNF. Se incluye el nombre para avisar de cédulas desconocidas.
    'asistencias', (
      SELECT COALESCE(json_agg(json_build_object('cedula_docente', a.cedula_docente, 'nombre_docente', a.nombre_docente,
                                                 'fecha', a.fecha, 'tipo', a.tipo, 'hora_registro', a.hora_registro)), '[]'::json)
      FROM asistencias_diarias a WHERE a.sede_id = p_sede AND a.fecha BETWEEN v_desde AND v_hasta),
    'feriados', (
      SELECT COALESCE(json_agg(json_build_object('fecha', f.fecha, 'codigo', f.codigo, 'nombre', f.nombre)), '[]'::json)
      FROM feriados_rrhh f WHERE f.fecha BETWEEN v_desde AND v_hasta AND (f.sede_id IS NULL OR f.sede_id = p_sede)),
    'novedades', (
      SELECT COALESCE(json_agg(json_build_object('cedula', n.cedula, 'fecha_desde', n.fecha_desde, 'fecha_hasta', n.fecha_hasta, 'codigo', n.codigo, 'nota', n.nota)), '[]'::json)
      FROM novedades_rrhh n WHERE n.sede_id = p_sede AND n.fecha_desde <= v_hasta AND n.fecha_hasta >= v_desde)
  );
END;
$$;
REVOKE ALL ON FUNCTION public._rrhh_datos_base(TEXT, TEXT, INT, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._rrhh_datos_base(TEXT, TEXT, INT, INT) TO service_role;
