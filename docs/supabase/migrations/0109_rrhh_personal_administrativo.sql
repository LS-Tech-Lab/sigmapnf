-- ============================================================================
-- 0109_rrhh_personal_administrativo.sql
-- ============================================================================
-- RRHH-2: el reporte de asistencia para RRHH también cubre al PERSONAL ADMINISTRATIVO
-- de la coordinación, en un archivo APARTE del de docentes.
--
-- Decisiones (acordadas con la coordinación):
--   · Dos archivos: reportes_rrhh.tipo = 'DOCENTE' | 'ADMINISTRATIVO'.
--   · Bloques administrativos fijos: MATUTINO 07:30–13:00 y VESPERTINO 13:00–17:30,
--     definidos por persona, día y trimestre (horarios_admin).
--   · Una persona puede ser administrativa Y docente (misma cédula): aparece en AMBOS
--     archivos. Cada archivo se evalúa contra SUS bloques usando el mismo par
--     entrada/salida del día (la base permite una ENTRADA y una SALIDA por persona/día/sede).
--   · Choque entre un bloque administrativo y una clase = ADVERTENCIA (no bloquea).
--   · Permisos: los de docentes (puedeEditarDocentes → personal; puedeEditarHorarios → horarios).
--
-- Compatibilidad hacia atrás: las funciones que ganan el parámetro p_tipo lo reciben
-- con DEFAULT 'DOCENTE', así el cliente anterior sigue funcionando sin cambios.
-- ============================================================================

-- ── 1. Personal administrativo ──────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.personal_admin (
  id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  sede_id    TEXT NOT NULL REFERENCES public.sedes(id),
  cedula     TEXT NOT NULL CHECK (length(btrim(cedula)) BETWEEN 5 AND 15),
  nombre     TEXT NOT NULL CHECK (length(btrim(nombre)) > 0),
  cargo      TEXT NOT NULL DEFAULT 'ASISTENTE ADMINISTRATIVO' CHECK (length(btrim(cargo)) > 0),
  condicion  TEXT CHECK (condicion IS NULL OR condicion IN ('ORDINARIO', 'CONTRATADO')),
  programa   TEXT NOT NULL DEFAULT '',          -- «PROGRAMA O DEPENDENCIA» del formato ('' = sin programa)
  activo     BOOLEAN NOT NULL DEFAULT true,
  creado_por UUID,
  creado_en  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_personal_admin_sede_cedula ON public.personal_admin (sede_id, cedula);

COMMENT ON TABLE public.personal_admin IS
  'Personal administrativo de la coordinación (reporte RRHH tipo ADMINISTRATIVO). Misma cédula que en docentes = persona con doble rol.';

CREATE TABLE IF NOT EXISTS public.horarios_admin (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  personal_id BIGINT NOT NULL REFERENCES public.personal_admin(id) ON DELETE CASCADE,
  lapso       TEXT NOT NULL,
  dia         TEXT NOT NULL CHECK (dia IN ('LUNES','MARTES','MIÉRCOLES','JUEVES','VIERNES')),
  bloque      TEXT NOT NULL CHECK (bloque IN ('MATUTINO','VESPERTINO')),
  hora_inicio TIME NOT NULL,
  hora_fin    TIME NOT NULL,
  CONSTRAINT horarios_admin_rango CHECK (hora_fin > hora_inicio),
  CONSTRAINT uq_horarios_admin UNIQUE (personal_id, lapso, dia, bloque)
);
CREATE INDEX IF NOT EXISTS idx_horarios_admin_lapso ON public.horarios_admin (lapso, personal_id);

COMMENT ON TABLE public.horarios_admin IS
  'Bloques administrativos por persona, día y trimestre. MATUTINO 07:30–13:00, VESPERTINO 13:00–17:30 (los fija la UI; la tabla admite otras horas).';

ALTER TABLE public.personal_admin ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.horarios_admin ENABLE ROW LEVEL SECURITY;

CREATE POLICY personal_admin_select ON public.personal_admin FOR SELECT TO authenticated
  USING ((tiene_permiso(auth.uid(), 'puedeEditarDocentes') OR tiene_permiso(auth.uid(), 'puedeEditarHorarios')
          OR tiene_permiso(auth.uid(), 'puedeVerReporteRRHH')) AND _rrhh_sede_ok(sede_id));
CREATE POLICY personal_admin_insert ON public.personal_admin FOR INSERT TO authenticated
  WITH CHECK (tiene_permiso(auth.uid(), 'puedeEditarDocentes') AND _rrhh_sede_ok(sede_id));
CREATE POLICY personal_admin_update ON public.personal_admin FOR UPDATE TO authenticated
  USING (tiene_permiso(auth.uid(), 'puedeEditarDocentes') AND _rrhh_sede_ok(sede_id))
  WITH CHECK (tiene_permiso(auth.uid(), 'puedeEditarDocentes') AND _rrhh_sede_ok(sede_id));
CREATE POLICY personal_admin_delete ON public.personal_admin FOR DELETE TO authenticated
  USING (tiene_permiso(auth.uid(), 'puedeEditarDocentes') AND _rrhh_sede_ok(sede_id));
GRANT SELECT, INSERT, UPDATE, DELETE ON public.personal_admin TO authenticated;

-- horarios_admin hereda la sede de su persona (la subconsulta pasa por la RLS de personal_admin).
CREATE POLICY horarios_admin_select ON public.horarios_admin FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.personal_admin p WHERE p.id = personal_id));
CREATE POLICY horarios_admin_insert ON public.horarios_admin FOR INSERT TO authenticated
  WITH CHECK (tiene_permiso(auth.uid(), 'puedeEditarHorarios')
              AND EXISTS (SELECT 1 FROM public.personal_admin p WHERE p.id = personal_id));
CREATE POLICY horarios_admin_delete ON public.horarios_admin FOR DELETE TO authenticated
  USING (tiene_permiso(auth.uid(), 'puedeEditarHorarios')
         AND EXISTS (SELECT 1 FROM public.personal_admin p WHERE p.id = personal_id));
GRANT SELECT, INSERT, DELETE ON public.horarios_admin TO authenticated;


-- ── 2. Novedades con ámbito (una persona con doble rol puede justificar solo una parte) ──
ALTER TABLE public.novedades_rrhh
  ADD COLUMN IF NOT EXISTS ambito TEXT NOT NULL DEFAULT 'TODOS'
  CHECK (ambito IN ('TODOS', 'DOCENTE', 'ADMINISTRATIVO'));
COMMENT ON COLUMN public.novedades_rrhh.ambito IS
  'A qué reporte aplica: TODOS (reposo, vacaciones…), DOCENTE o ADMINISTRATIVO (p. ej. faltó a clases pero cumplió su horario administrativo).';


-- ── 3. Tipo de reporte ──────────────────────────────────────────────────────
ALTER TABLE public.reportes_rrhh
  ADD COLUMN IF NOT EXISTS tipo TEXT NOT NULL DEFAULT 'DOCENTE'
  CHECK (tipo IN ('DOCENTE', 'ADMINISTRATIVO'));
ALTER TABLE public.reportes_rrhh DROP CONSTRAINT IF EXISTS uq_reportes_rrhh;
ALTER TABLE public.reportes_rrhh ADD CONSTRAINT uq_reportes_rrhh UNIQUE (sede_id, tipo, programa, anio, mes);


-- ── 4. Helpers ──────────────────────────────────────────────────────────────
-- Misma normalización que src/utils/rrhh/cedula.js (claveCedula): "V-12.345.678" = "12345678".
CREATE OR REPLACE FUNCTION public._rrhh_clave_cedula(p TEXT)
RETURNS TEXT LANGUAGE sql IMMUTABLE
AS $$ SELECT regexp_replace(regexp_replace(upper(COALESCE(p, '')), '[^0-9A-Z]', '', 'g'), '^V(?=[0-9])', '') $$;
REVOKE ALL ON FUNCTION public._rrhh_clave_cedula(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._rrhh_clave_cedula(TEXT) TO authenticated, service_role;

-- Personas con DOBLE ROL (misma cédula en docentes y personal_admin): sus bloques
-- administrativos y sus clases en los lapsos indicados, para detectar choques.
CREATE OR REPLACE FUNCTION public._rrhh_cruce(p_sede TEXT, p_lapsos TEXT[])
RETURNS JSON
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  WITH comunes AS (
    SELECT pa.id AS personal_id, pa.cedula, pa.nombre, d.id AS docente_id
    FROM personal_admin pa
    JOIN docentes d ON d.sede_id = pa.sede_id
                   AND _rrhh_clave_cedula(d.cedula) = _rrhh_clave_cedula(pa.cedula)
                   AND _rrhh_clave_cedula(d.cedula) <> ''
    WHERE pa.sede_id = p_sede AND pa.activo)
  SELECT json_build_object(
    'admin', COALESCE((SELECT json_agg(json_build_object('cedula', c.cedula, 'nombre', c.nombre, 'lapso', h.lapso, 'dia', h.dia,
                         'bloque', h.bloque, 'hora_inicio', to_char(h.hora_inicio, 'HH24:MI'), 'hora_fin', to_char(h.hora_fin, 'HH24:MI')))
                       FROM comunes c JOIN horarios_admin h ON h.personal_id = c.personal_id
                       WHERE h.lapso = ANY(p_lapsos)), '[]'::json),
    'clases', COALESCE((SELECT json_agg(json_build_object('cedula', c.cedula, 'nombre', c.nombre, 'lapso', hz.lapso, 'dia', hz.dia,
                         'hora', hz.hora, 'programa', hz.programa))
                        FROM comunes c JOIN horarios hz ON hz.docente_id = c.docente_id AND hz.sede_id = p_sede
                        WHERE hz.lapso = ANY(p_lapsos)), '[]'::json));
$$;
REVOKE ALL ON FUNCTION public._rrhh_cruce(TEXT, TEXT[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._rrhh_cruce(TEXT, TEXT[]) TO service_role;

-- Programas/dependencias con personal administrativo activo (el cron genera un reporte por cada uno).
CREATE OR REPLACE FUNCTION public._rrhh_programas_admin(p_sede TEXT)
RETURNS TEXT[]
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$ SELECT COALESCE(array_agg(DISTINCT programa ORDER BY programa), ARRAY[]::text[]) FROM personal_admin WHERE sede_id = p_sede AND activo $$;
REVOKE ALL ON FUNCTION public._rrhh_programas_admin(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._rrhh_programas_admin(TEXT) TO service_role;


-- ── 5. Datos base por tipo ──────────────────────────────────────────────────
DROP FUNCTION IF EXISTS public._rrhh_datos_base(TEXT, TEXT, INT, INT);
CREATE OR REPLACE FUNCTION public._rrhh_datos_base(p_sede TEXT, p_programa TEXT, p_anio INT, p_mes INT, p_tipo TEXT DEFAULT 'DOCENTE')
RETURNS JSON
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_desde DATE := make_date(p_anio, p_mes, 1);
  v_hasta DATE := (make_date(p_anio, p_mes, 1) + INTERVAL '1 month - 1 day')::date;
  v_lapsos TEXT[];
  v_conocidas JSON;
BEGIN
  IF p_tipo NOT IN ('DOCENTE', 'ADMINISTRATIVO') THEN
    RAISE EXCEPTION 'Tipo de reporte no válido: %', p_tipo;
  END IF;
  v_lapsos := ARRAY(SELECT t.lapso FROM trimestres t WHERE t.fecha_inicio <= v_hasta AND t.fecha_fin >= v_desde);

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
        FROM trimestres t WHERE t.fecha_inicio <= v_hasta AND t.fecha_fin >= v_desde),
      'personal', (
        SELECT COALESCE(json_agg(json_build_object('id', pa.id, 'cedula', pa.cedula, 'nombre', upper(pa.nombre),
                 'cargo', pa.cargo, 'condicion', pa.condicion, 'programa', pa.programa)), '[]'::json)
        FROM personal_admin pa WHERE pa.sede_id = p_sede AND pa.activo AND (p_programa = '' OR pa.programa = p_programa)),
      'bloques_admin', (
        SELECT COALESCE(json_agg(json_build_object('personal_id', h.personal_id, 'lapso', h.lapso, 'dia', h.dia, 'bloque', h.bloque,
                 'hora_inicio', to_char(h.hora_inicio, 'HH24:MI'), 'hora_fin', to_char(h.hora_fin, 'HH24:MI'))), '[]'::json)
        FROM horarios_admin h JOIN personal_admin pa ON pa.id = h.personal_id
        WHERE pa.sede_id = p_sede AND pa.activo AND (p_programa = '' OR pa.programa = p_programa) AND h.lapso = ANY(v_lapsos)),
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
$$;
REVOKE ALL ON FUNCTION public._rrhh_datos_base(TEXT, TEXT, INT, INT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._rrhh_datos_base(TEXT, TEXT, INT, INT, TEXT) TO service_role;

DROP FUNCTION IF EXISTS public.rrhh_datos_base(TEXT, TEXT, INT, INT);
CREATE OR REPLACE FUNCTION public.rrhh_datos_base(p_sede TEXT, p_programa TEXT, p_anio INT, p_mes INT, p_tipo TEXT DEFAULT 'DOCENTE')
RETURNS JSON
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF p_mes NOT BETWEEN 1 AND 12 OR p_anio NOT BETWEEN 2020 AND 2100 THEN
    RETURN json_build_object('ok', false, 'codigo', 'PERIODO_INVALIDO', 'mensaje', 'Mes o año inválido.');
  END IF;
  IF COALESCE(p_tipo, '') NOT IN ('DOCENTE', 'ADMINISTRATIVO') THEN
    RETURN json_build_object('ok', false, 'codigo', 'TIPO_INVALIDO', 'mensaje', 'Tipo de reporte no válido.');
  END IF;
  IF NOT _rrhh_acceso_ok(p_sede, p_programa, 'puedeVerReporteRRHH') THEN
    RETURN json_build_object('ok', false, 'codigo', 'SIN_PERMISO', 'mensaje', 'Sin permiso para generar el reporte de RRHH en esta sede/programa.');
  END IF;
  RETURN json_build_object('ok', true, 'datos', _rrhh_datos_base(p_sede, COALESCE(p_programa, ''), p_anio, p_mes, p_tipo));
END;
$$;
REVOKE ALL ON FUNCTION public.rrhh_datos_base(TEXT, TEXT, INT, INT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rrhh_datos_base(TEXT, TEXT, INT, INT, TEXT) TO authenticated;

DROP FUNCTION IF EXISTS public.rrhh_obtener_reporte(TEXT, TEXT, INT, INT);
CREATE OR REPLACE FUNCTION public.rrhh_obtener_reporte(p_sede TEXT, p_programa TEXT, p_anio INT, p_mes INT, p_tipo TEXT DEFAULT 'DOCENTE')
RETURNS JSON
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE v_r reportes_rrhh;
BEGIN
  IF NOT _rrhh_acceso_ok(p_sede, p_programa, 'puedeVerReporteRRHH') THEN
    RETURN json_build_object('ok', false, 'codigo', 'SIN_PERMISO', 'mensaje', 'Sin permiso para ver el reporte de RRHH.');
  END IF;
  SELECT * INTO v_r FROM reportes_rrhh
   WHERE sede_id = p_sede AND tipo = COALESCE(p_tipo, 'DOCENTE') AND programa = COALESCE(p_programa, '') AND anio = p_anio AND mes = p_mes;
  IF NOT FOUND THEN RETURN json_build_object('ok', true, 'reporte', NULL); END IF;
  RETURN json_build_object('ok', true,
    'reporte', to_jsonb(v_r),
    'celdas', (SELECT COALESCE(json_agg(json_build_object(
                 'cedula', c.cedula, 'fecha', c.fecha, 'codigo', c.codigo, 'codigoAuto', c.codigo_auto,
                 'requiereRevision', c.requiere_revision, 'motivo', c.motivo, 'origen', c.origen,
                 'revisadoPor', c.revisado_nombre, 'revisadoEn', c.revisado_en, 'nota', c.nota)), '[]'::json)
               FROM reportes_rrhh_celdas c WHERE c.reporte_id = v_r.id));
END;
$$;
REVOKE ALL ON FUNCTION public.rrhh_obtener_reporte(TEXT, TEXT, INT, INT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rrhh_obtener_reporte(TEXT, TEXT, INT, INT, TEXT) TO authenticated;

-- Para la pantalla de horarios administrativos: clases de quienes tienen doble rol en un lapso.
CREATE OR REPLACE FUNCTION public.rrhh_cruce_admin_docente(p_sede TEXT, p_lapso TEXT)
RETURNS JSON
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF NOT (_rrhh_sede_ok(p_sede) AND (tiene_permiso(auth.uid(), 'puedeEditarHorarios')
          OR tiene_permiso(auth.uid(), 'puedeEditarDocentes') OR tiene_permiso(auth.uid(), 'puedeVerReporteRRHH'))) THEN
    RETURN json_build_object('ok', false, 'codigo', 'SIN_PERMISO', 'mensaje', 'Sin permiso para ver los horarios del personal.');
  END IF;
  RETURN json_build_object('ok', true, 'cruce', _rrhh_cruce(p_sede, ARRAY[p_lapso]));
END;
$$;
REVOKE ALL ON FUNCTION public.rrhh_cruce_admin_docente(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rrhh_cruce_admin_docente(TEXT, TEXT) TO authenticated;


-- ── 6. Guardar (con tipo) ───────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public._rrhh_guardar_reporte(p_payload JSONB, p_usuario UUID, p_elaborado_nombre TEXT DEFAULT NULL, p_elaborado_cargo TEXT DEFAULT NULL)
RETURNS JSON
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_id UUID; v_estado TEXT; v_pend INT;
  v_sede TEXT := p_payload->>'sede_id';
  v_tipo TEXT := COALESCE(NULLIF(p_payload->>'tipo', ''), 'DOCENTE');
  v_prog TEXT := COALESCE(p_payload->>'programa', '');
  v_anio INT  := (p_payload->>'anio')::int;
  v_mes  INT  := (p_payload->>'mes')::int;
  v_personal JSONB := COALESCE(p_payload->'personal', '[]'::jsonb);
BEGIN
  IF v_sede IS NULL OR NOT EXISTS (SELECT 1 FROM sedes WHERE id = v_sede) THEN
    RETURN json_build_object('ok', false, 'codigo', 'SEDE_INVALIDA', 'mensaje', 'Sede no válida.');
  END IF;
  IF v_tipo NOT IN ('DOCENTE', 'ADMINISTRATIVO') THEN
    RETURN json_build_object('ok', false, 'codigo', 'TIPO_INVALIDO', 'mensaje', 'Tipo de reporte no válido.');
  END IF;

  SELECT id, estado INTO v_id, v_estado FROM reportes_rrhh
   WHERE sede_id = v_sede AND tipo = v_tipo AND programa = v_prog AND anio = v_anio AND mes = v_mes FOR UPDATE;

  IF v_id IS NOT NULL AND v_estado IN ('AUTORIZADO','ENVIADO','CONFIRMADO') THEN
    RETURN json_build_object('ok', false, 'codigo', 'REPORTE_BLOQUEADO',
      'mensaje', 'El reporte ya fue autorizado y no puede modificarse (instructivo de RRHH).');
  END IF;

  IF v_id IS NULL THEN
    INSERT INTO reportes_rrhh (sede_id, tipo, programa, anio, mes, lapso, parametros, personal, advertencias, generado_por, elaborado_nombre, elaborado_cargo)
    VALUES (v_sede, v_tipo, v_prog, v_anio, v_mes, p_payload->>'lapso',
            COALESCE(p_payload->'parametros', '{}'::jsonb), v_personal, COALESCE(p_payload->'advertencias', '{}'::jsonb),
            p_usuario, p_elaborado_nombre, p_elaborado_cargo)
    RETURNING id INTO v_id;
  ELSE
    -- Regenerar reinicia el reconocimiento de avisos: los datos pueden haber cambiado.
    UPDATE reportes_rrhh SET lapso = p_payload->>'lapso',
           parametros   = COALESCE(p_payload->'parametros', parametros),
           personal     = v_personal,
           advertencias = COALESCE(p_payload->'advertencias', '{}'::jsonb),
           generado_en = now(), generado_por = p_usuario,
           elaborado_nombre = COALESCE(p_elaborado_nombre, elaborado_nombre),
           elaborado_cargo  = COALESCE(p_elaborado_cargo,  elaborado_cargo)
     WHERE id = v_id;
    -- Se descartan las celdas automáticas; las que una persona ya revisó se conservan...
    DELETE FROM reportes_rrhh_celdas WHERE reporte_id = v_id AND revisado_por IS NULL;
  END IF;

  INSERT INTO reportes_rrhh_celdas (reporte_id, cedula, fecha, codigo, codigo_auto, requiere_revision, motivo, origen)
  SELECT v_id, c->>'cedula', (c->>'fecha')::date, NULLIF(c->>'codigo',''), NULLIF(c->>'codigo_auto',''),
         COALESCE((c->>'requiere_revision')::boolean, false), c->>'motivo', 'AUTO'
  FROM jsonb_array_elements(COALESCE(p_payload->'celdas', '[]'::jsonb)) c
  ON CONFLICT (reporte_id, cedula, fecha) DO NOTHING;

  -- ...pero no las de alguien que ya no está en el reporte o cambió de clave (p. ej. le
  -- cargaron la cédula): quedarían fuera de la vista y alterarían la huella.
  DELETE FROM reportes_rrhh_celdas
   WHERE reporte_id = v_id
     AND cedula NOT IN (SELECT p->>'cedula' FROM jsonb_array_elements(v_personal) p);

  v_estado := _rrhh_recalcular_estado(v_id);
  SELECT count(*) INTO v_pend FROM reportes_rrhh_celdas
   WHERE reporte_id = v_id AND requiere_revision AND revisado_por IS NULL;

  RETURN json_build_object('ok', true, 'reporte_id', v_id, 'estado', v_estado, 'pendientes', v_pend);
END;
$$;
REVOKE ALL ON FUNCTION public._rrhh_guardar_reporte(JSONB, UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._rrhh_guardar_reporte(JSONB, UUID, TEXT, TEXT) TO service_role;


-- ── 7. Autorizar: administrativos sin horario también exigen reconocimiento ──
CREATE OR REPLACE FUNCTION public.rrhh_cambiar_estado(p_reporte UUID, p_estado TEXT, p_datos JSONB DEFAULT '{}'::jsonb)
RETURNS JSON
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_r reportes_rrhh; v_pend INT; v_huella TEXT; v_perfil user_profiles;
  v_av JSONB; v_n_dias INT; v_n_ci INT; v_n_hu INT; v_n_sh INT;
BEGIN
  SELECT * INTO v_r FROM reportes_rrhh WHERE id = p_reporte FOR UPDATE;
  IF NOT FOUND OR NOT _rrhh_acceso_ok(v_r.sede_id, v_r.programa, 'puedeAutorizarReporteRRHH') THEN
    RETURN json_build_object('ok', false, 'codigo', 'SIN_PERMISO', 'mensaje', 'Sin permiso para autorizar reportes de RRHH.');
  END IF;

  IF NOT ((v_r.estado = 'LISTO'      AND p_estado = 'AUTORIZADO')
       OR (v_r.estado = 'AUTORIZADO' AND p_estado = 'ENVIADO')
       OR (v_r.estado = 'ENVIADO'    AND p_estado = 'CONFIRMADO')) THEN
    RETURN json_build_object('ok', false, 'codigo', 'TRANSICION_INVALIDA',
      'mensaje', format('No se puede pasar de %s a %s.', v_r.estado, p_estado));
  END IF;

  SELECT * INTO v_perfil FROM user_profiles WHERE id = auth.uid();

  IF p_estado = 'AUTORIZADO' THEN
    SELECT count(*) INTO v_pend FROM reportes_rrhh_celdas
     WHERE reporte_id = p_reporte AND requiere_revision AND revisado_por IS NULL;
    IF v_pend > 0 THEN
      RETURN json_build_object('ok', false, 'codigo', 'HAY_PENDIENTES',
        'mensaje', format('Quedan %s excepciones sin revisar.', v_pend));
    END IF;

    -- Huecos en los datos de entrada: no se firma "a ciegas".
    v_av := COALESCE(v_r.advertencias, '{}'::jsonb);
    v_n_dias := COALESCE(jsonb_array_length(v_av->'diasSinRegistros'), 0);
    v_n_ci   := COALESCE(jsonb_array_length(v_av->'sinCedula'), 0);
    v_n_hu   := COALESCE(jsonb_array_length(v_av->'scansHuerfanos'), 0);
    v_n_sh   := COALESCE(jsonb_array_length(v_av->'sinHorario'), 0);   -- administrativos sin horario definido
    IF (v_n_dias + v_n_ci + v_n_hu + v_n_sh) > 0 AND COALESCE(p_datos->>'reconoce_advertencias', 'false') <> 'true' THEN
      RETURN json_build_object('ok', false, 'codigo', 'ADVERTENCIAS_SIN_RECONOCER',
        'mensaje', format('El reporte tiene avisos sin reconocer: %s días sin registros QR, %s personas sin cédula, %s registros con cédula desconocida, %s administrativos sin horario.',
                          v_n_dias, v_n_ci, v_n_hu, v_n_sh));
    END IF;

    SELECT encode(sha256(convert_to(COALESCE(string_agg(l, E'\n' ORDER BY l COLLATE "C"), ''), 'UTF8')), 'hex') INTO v_huella
      FROM (SELECT cedula || '|' || fecha::text || '|' || COALESCE(codigo, '') AS l
              FROM reportes_rrhh_celdas WHERE reporte_id = p_reporte) x;
    UPDATE reportes_rrhh SET estado = 'AUTORIZADO', huella = v_huella, autorizado_por = auth.uid(), autorizado_en = now(),
           autorizado_nombre = COALESCE(NULLIF(btrim(p_datos->>'nombre'), ''), v_perfil.nombre, v_perfil.email),
           autorizado_cargo  = NULLIF(btrim(p_datos->>'cargo'), ''),
           advertencias = CASE WHEN (v_n_dias + v_n_ci + v_n_hu + v_n_sh) > 0
             THEN advertencias || jsonb_build_object('reconocidas_por', COALESCE(v_perfil.nombre, v_perfil.email), 'reconocidas_en', now())
             ELSE advertencias END
     WHERE id = p_reporte;
  ELSIF p_estado = 'ENVIADO' THEN
    UPDATE reportes_rrhh SET estado = 'ENVIADO', enviado_en = now() WHERE id = p_reporte;
  ELSE
    UPDATE reportes_rrhh SET estado = 'CONFIRMADO', confirmado_en = now(),
           confirmado_nombre = COALESCE(NULLIF(btrim(p_datos->>'nombre'), ''), 'Dirección de Recursos Humanos')
     WHERE id = p_reporte;
  END IF;

  PERFORM log_audit_event('rrhh_reporte_' || lower(p_estado), 'reportes_rrhh', p_reporte::text, v_r.lapso, NULLIF(v_r.programa, ''),
    format('Reporte RRHH %s/%s → %s', v_r.mes, v_r.anio, p_estado)
      || CASE WHEN p_estado = 'AUTORIZADO' AND (COALESCE(v_n_dias,0) + COALESCE(v_n_ci,0) + COALESCE(v_n_hu,0) + COALESCE(v_n_sh,0)) > 0
              THEN format(' (avisos reconocidos: %s días sin registros, %s sin cédula, %s cédulas desconocidas, %s sin horario)', v_n_dias, v_n_ci, v_n_hu, v_n_sh)
              ELSE '' END,
    NULL, NULL);
  RETURN json_build_object('ok', true, 'estado', p_estado, 'huella', v_huella);
END;
$$;
REVOKE ALL ON FUNCTION public.rrhh_cambiar_estado(UUID, TEXT, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rrhh_cambiar_estado(UUID, TEXT, JSONB) TO authenticated;
