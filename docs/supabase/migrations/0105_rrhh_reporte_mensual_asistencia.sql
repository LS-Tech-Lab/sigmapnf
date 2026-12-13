-- ============================================================================
-- 0105_rrhh_reporte_mensual_asistencia.sql
-- ============================================================================
-- RRHH-1: reporte mensual de asistencia en el formato oficial "Control de
-- Asistencia" de la Dirección de Recursos Humanos (UNERMB), generado a partir
-- de los registros QR (asistencias_diarias) en vez de llenarse a mano.
--
-- Flujo (ver docs/FLUJO_REPORTE_RRHH.md):
--   BORRADOR/EN_REVISION → LISTO → AUTORIZADO → ENVIADO → CONFIRMADO
--   · El sistema resuelve solo los códigos (N, 01–22) con src/utils/rrhh/*.
--   · Solo las "excepciones" (tardanzas, salidas anticipadas, inasistencias,
--     contradicciones) quedan en la bandeja de revisión humana.
--   · Al AUTORIZAR se calcula en el servidor una huella SHA-256 del contenido
--     y el reporte queda inmutable ("una vez consignadas las asistencias, estas
--     no podrán ser modificadas" — instructivo de llenado del formato).
--
-- Qué agrega:
--   1. docentes.cargo / docentes.condicion        (columnas que pide el formato)
--   2. feriados_rrhh                               (calendario → códigos 09–11, 13–18)
--   3. novedades_rrhh                              (justificaciones, reposos, vacaciones…)
--   4. reportes_rrhh + reportes_rrhh_celdas        (estado y contenido del reporte)
--   5. RPCs: rrhh_datos_base, rrhh_guardar_reporte, rrhh_obtener_reporte,
--            rrhh_revisar_celda, rrhh_cambiar_estado
--      + variantes internas _rrhh_* SOLO service_role (las usa el cron mensual
--        api/rrhh-cron.js, que corre sin sesión de usuario).
--   6. Permisos nuevos (se asignan desde Usuarios → Roles; no hay GRANT por rol):
--        puedeVerReporteRRHH            ver, generar y revisar excepciones
--        puedeAutorizarReporteRRHH      autorizar / marcar enviado / confirmado
--        puedeGestionarNovedadesRRHH    feriados y novedades
--
-- Diseño de seguridad (mismos patrones que 0070/0075):
--   · Las tablas NO tienen políticas de INSERT/UPDATE/DELETE para
--     `authenticated` en reportes: toda escritura pasa por RPC SECURITY DEFINER
--     que valida permiso, sede y programa (PROG-3) con auth.uid().
--   · REVOKE explícito de PUBLIC y anon en cada función.
-- ============================================================================


-- ── 1. docentes: cargo y condición ──────────────────────────────────────────
ALTER TABLE public.docentes
  ADD COLUMN IF NOT EXISTS cargo     TEXT,
  ADD COLUMN IF NOT EXISTS condicion TEXT;

ALTER TABLE public.docentes
  DROP CONSTRAINT IF EXISTS docentes_condicion_valida;
ALTER TABLE public.docentes
  ADD CONSTRAINT docentes_condicion_valida
  CHECK (condicion IS NULL OR condicion IN ('ORDINARIO', 'CONTRATADO'));

COMMENT ON COLUMN public.docentes.cargo IS
  'Cargo actual, tal cual va en el formato de RRHH. NULL → el reporte usa "DOCENTE".';
COMMENT ON COLUMN public.docentes.condicion IS
  'ORDINARIO | CONTRATADO (campo CONDICIÓN del formato de RRHH). NULL = sin completar.';


-- ── 2. Helper: ¿el usuario puede operar sobre esta sede? ────────────────────
CREATE OR REPLACE FUNCTION public._rrhh_sede_ok(p_sede TEXT)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT tiene_permiso(auth.uid(), 'puedeVerTodasLasSedes')
      OR EXISTS (SELECT 1 FROM user_profiles up WHERE up.id = auth.uid() AND up.sede_id = p_sede);
$$;
REVOKE ALL ON FUNCTION public._rrhh_sede_ok(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._rrhh_sede_ok(TEXT) TO authenticated;


-- ── 3. feriados_rrhh ────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.feriados_rrhh (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  fecha      DATE NOT NULL,
  codigo     TEXT NOT NULL CHECK (codigo IN ('09','10','11','13','14','15','16','17','18')),
  nombre     TEXT NOT NULL CHECK (length(btrim(nombre)) > 0),
  sede_id    TEXT REFERENCES public.sedes(id),       -- NULL = aplica a todas las sedes
  creado_por UUID,
  creado_en  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_feriados_rrhh_fecha_sede
  ON public.feriados_rrhh (fecha, COALESCE(sede_id, '*'));
CREATE INDEX IF NOT EXISTS idx_feriados_rrhh_fecha ON public.feriados_rrhh (fecha);

COMMENT ON TABLE public.feriados_rrhh IS
  'Calendario de días no laborables que el reporte RRHH marca solo (códigos 09–11, 13–18). '
  'Las filas semilla son los feriados nacionales de la LOTTT para 2026–2027: VERIFICAR contra el calendario oficial de la universidad.';

ALTER TABLE public.feriados_rrhh ENABLE ROW LEVEL SECURITY;

CREATE POLICY feriados_rrhh_select ON public.feriados_rrhh FOR SELECT TO authenticated
  USING (tiene_permiso(auth.uid(), 'puedeVerReporteRRHH') OR tiene_permiso(auth.uid(), 'puedeGestionarNovedadesRRHH'));
CREATE POLICY feriados_rrhh_insert ON public.feriados_rrhh FOR INSERT TO authenticated
  WITH CHECK (tiene_permiso(auth.uid(), 'puedeGestionarNovedadesRRHH')
              AND (sede_id IS NULL AND tiene_permiso(auth.uid(), 'puedeVerTodasLasSedes') OR sede_id IS NOT NULL AND _rrhh_sede_ok(sede_id)));
CREATE POLICY feriados_rrhh_delete ON public.feriados_rrhh FOR DELETE TO authenticated
  USING (tiene_permiso(auth.uid(), 'puedeGestionarNovedadesRRHH')
         AND (sede_id IS NULL AND tiene_permiso(auth.uid(), 'puedeVerTodasLasSedes') OR sede_id IS NOT NULL AND _rrhh_sede_ok(sede_id)));
GRANT SELECT, INSERT, DELETE ON public.feriados_rrhh TO authenticated;

-- Semilla: feriados nacionales (LOTTT art. 184) 2026–2027. Carnaval y Semana Santa
-- calculados desde la Pascua (5-abr-2026 / 28-mar-2027).
INSERT INTO public.feriados_rrhh (fecha, codigo, nombre) VALUES
  ('2026-01-01','09','Año Nuevo'),
  ('2026-02-16','10','Carnaval'), ('2026-02-17','10','Carnaval'),
  ('2026-04-02','11','Jueves Santo'), ('2026-04-03','11','Viernes Santo'),
  ('2026-04-19','09','Declaración de la Independencia'),
  ('2026-05-01','14','Día del Trabajador'),
  ('2026-06-24','09','Batalla de Carabobo'),
  ('2026-07-05','09','Día de la Independencia'),
  ('2026-07-24','09','Natalicio del Libertador'),
  ('2026-10-12','09','Día de la Resistencia Indígena'),
  ('2026-11-18','09','Día de La Chinita (Zulia)'),
  ('2026-12-24','09','Nochebuena'), ('2026-12-25','09','Navidad'), ('2026-12-31','09','Fin de Año'),
  ('2027-01-01','09','Año Nuevo'),
  ('2027-02-08','10','Carnaval'), ('2027-02-09','10','Carnaval'),
  ('2027-03-25','11','Jueves Santo'), ('2027-03-26','11','Viernes Santo'),
  ('2027-04-19','09','Declaración de la Independencia'),
  ('2027-05-01','14','Día del Trabajador'),
  ('2027-06-24','09','Batalla de Carabobo'),
  ('2027-07-05','09','Día de la Independencia'),
  ('2027-07-24','09','Natalicio del Libertador'),
  ('2027-10-12','09','Día de la Resistencia Indígena'),
  ('2027-11-18','09','Día de La Chinita (Zulia)'),
  ('2027-12-24','09','Nochebuena'), ('2027-12-25','09','Navidad'), ('2027-12-31','09','Fin de Año')
ON CONFLICT DO NOTHING;


-- ── 4. novedades_rrhh ───────────────────────────────────────────────────────
-- Todo lo que el escaneo QR no puede saber: justificaciones, reposos, vacaciones…
CREATE TABLE IF NOT EXISTS public.novedades_rrhh (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sede_id     TEXT NOT NULL REFERENCES public.sedes(id),
  cedula      TEXT NOT NULL,
  fecha_desde DATE NOT NULL,
  fecha_hasta DATE NOT NULL,
  codigo      TEXT NOT NULL CHECK (codigo IN ('01','03','06','07','08','12','19','20','21','22')),
  nota        TEXT,
  creado_por  UUID,
  creado_en   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT novedades_rrhh_rango CHECK (fecha_hasta >= fecha_desde),
  CONSTRAINT novedades_rrhh_max_un_anio CHECK (fecha_hasta - fecha_desde <= 366)
);
CREATE INDEX IF NOT EXISTS idx_novedades_rrhh_busqueda ON public.novedades_rrhh (sede_id, cedula, fecha_desde, fecha_hasta);

COMMENT ON TABLE public.novedades_rrhh IS
  'Novedades por persona y rango de fechas que reemplazan o justifican la asistencia: '
  '01/03 justifican una tardanza/salida anticipada; 06 inasistencia justificada (exige soporte); '
  '07 traslado; 08 cursos/talleres; 12 vacaciones; 19 trabajo extra; 20 reposo médico; 21 otras actividades; 22 permiso no remunerado.';

ALTER TABLE public.novedades_rrhh ENABLE ROW LEVEL SECURITY;

CREATE POLICY novedades_rrhh_select ON public.novedades_rrhh FOR SELECT TO authenticated
  USING ((tiene_permiso(auth.uid(), 'puedeVerReporteRRHH') OR tiene_permiso(auth.uid(), 'puedeGestionarNovedadesRRHH'))
         AND _rrhh_sede_ok(sede_id));
CREATE POLICY novedades_rrhh_insert ON public.novedades_rrhh FOR INSERT TO authenticated
  WITH CHECK (tiene_permiso(auth.uid(), 'puedeGestionarNovedadesRRHH') AND _rrhh_sede_ok(sede_id));
CREATE POLICY novedades_rrhh_delete ON public.novedades_rrhh FOR DELETE TO authenticated
  USING (tiene_permiso(auth.uid(), 'puedeGestionarNovedadesRRHH') AND _rrhh_sede_ok(sede_id));
GRANT SELECT, INSERT, DELETE ON public.novedades_rrhh TO authenticated;


-- ── 5. reportes_rrhh + celdas ───────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.reportes_rrhh (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sede_id          TEXT NOT NULL REFERENCES public.sedes(id),
  programa         TEXT NOT NULL DEFAULT '',          -- '' = todos los programas de la sede
  anio             SMALLINT NOT NULL CHECK (anio BETWEEN 2020 AND 2100),
  mes              SMALLINT NOT NULL CHECK (mes BETWEEN 1 AND 12),
  lapso            TEXT,
  estado           TEXT NOT NULL DEFAULT 'BORRADOR'
                   CHECK (estado IN ('BORRADOR','EN_REVISION','LISTO','AUTORIZADO','ENVIADO','CONFIRMADO')),
  parametros       JSONB NOT NULL DEFAULT '{}'::jsonb, -- tolerancias usadas (auditabilidad)
  personal         JSONB NOT NULL DEFAULT '[]'::jsonb, -- [{cedula,nombre,cargo,condicion,horario}] en orden
  observaciones    TEXT,
  huella           TEXT,                                -- SHA-256, solo desde AUTORIZADO
  generado_en      TIMESTAMPTZ NOT NULL DEFAULT now(),
  generado_por     UUID,                                -- NULL = cron automático
  elaborado_nombre TEXT, elaborado_cargo TEXT,
  autorizado_por   UUID, autorizado_en TIMESTAMPTZ, autorizado_nombre TEXT, autorizado_cargo TEXT,
  enviado_en       TIMESTAMPTZ,
  confirmado_en    TIMESTAMPTZ, confirmado_nombre TEXT,
  CONSTRAINT uq_reportes_rrhh UNIQUE (sede_id, programa, anio, mes)
);

CREATE TABLE IF NOT EXISTS public.reportes_rrhh_celdas (
  reporte_id        UUID NOT NULL REFERENCES public.reportes_rrhh(id) ON DELETE CASCADE,
  cedula            TEXT NOT NULL,
  fecha             DATE NOT NULL,
  codigo            TEXT CHECK (codigo IS NULL OR codigo ~ '^(N|0[1-9]|1[0-9]|2[0-2])$'),
  codigo_auto       TEXT,
  requiere_revision BOOLEAN NOT NULL DEFAULT false,
  motivo            TEXT,
  origen            TEXT NOT NULL DEFAULT 'AUTO' CHECK (origen IN ('AUTO','MANUAL')),
  revisado_por      UUID,
  revisado_nombre   TEXT,
  revisado_en       TIMESTAMPTZ,
  nota              TEXT,
  PRIMARY KEY (reporte_id, cedula, fecha)
);
CREATE INDEX IF NOT EXISTS idx_rrhh_celdas_pendientes
  ON public.reportes_rrhh_celdas (reporte_id) WHERE requiere_revision AND revisado_por IS NULL;

ALTER TABLE public.reportes_rrhh        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reportes_rrhh_celdas ENABLE ROW LEVEL SECURITY;

-- Solo lectura directa; toda escritura es por RPC.
CREATE POLICY reportes_rrhh_select ON public.reportes_rrhh FOR SELECT TO authenticated
  USING (tiene_permiso(auth.uid(), 'puedeVerReporteRRHH') AND _rrhh_sede_ok(sede_id)
         AND usuario_puede_ver_programa(programa));   -- '' (todos) solo si el rol no restringe programa
CREATE POLICY reportes_rrhh_celdas_select ON public.reportes_rrhh_celdas FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.reportes_rrhh r WHERE r.id = reporte_id));  -- hereda la RLS del padre
GRANT SELECT ON public.reportes_rrhh, public.reportes_rrhh_celdas TO authenticated;


-- ── 6. Funciones internas (service_role) ────────────────────────────────────

-- 6.1 Todo lo necesario para construir la matriz, en UN json (sin el tope de 1000 filas de PostgREST).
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
    'docentes', (
      SELECT COALESCE(json_agg(json_build_object(
               'id', d.id, 'cedula', d.cedula,
               'nombre', upper(COALESCE(d.nombre_display, d.nombre_raw)),
               'cargo', d.cargo, 'condicion', d.condicion)), '[]'::json)
      FROM docentes d WHERE d.sede_id = p_sede AND d.cedula IS NOT NULL),
    -- Las asistencias NO se filtran por programa: un docente que escaneó ese día está presente
    -- aunque lo haya hecho en otro PNF.
    'asistencias', (
      SELECT COALESCE(json_agg(json_build_object('cedula_docente', a.cedula_docente, 'fecha', a.fecha, 'tipo', a.tipo, 'hora_registro', a.hora_registro)), '[]'::json)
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

-- 6.2 Programas con horario ese mes (el cron genera un reporte por programa).
CREATE OR REPLACE FUNCTION public._rrhh_programas_con_horario(p_sede TEXT, p_anio INT, p_mes INT)
RETURNS TEXT[]
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT COALESCE(array_agg(DISTINCT h.programa ORDER BY h.programa), ARRAY[]::text[])
  FROM horarios h
  WHERE h.sede_id = p_sede AND h.programa IS NOT NULL
    AND h.lapso IN (SELECT t.lapso FROM trimestres t
                    WHERE t.fecha_inicio <= (make_date(p_anio, p_mes, 1) + INTERVAL '1 month - 1 day')::date
                      AND t.fecha_fin    >= make_date(p_anio, p_mes, 1));
$$;
REVOKE ALL ON FUNCTION public._rrhh_programas_con_horario(TEXT, INT, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._rrhh_programas_con_horario(TEXT, INT, INT) TO service_role;

-- 6.3 Estado según pendientes.
CREATE OR REPLACE FUNCTION public._rrhh_recalcular_estado(p_reporte UUID)
RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE v_pend INT; v_estado TEXT;
BEGIN
  SELECT estado INTO v_estado FROM reportes_rrhh WHERE id = p_reporte;
  IF v_estado NOT IN ('BORRADOR','EN_REVISION','LISTO') THEN RETURN v_estado; END IF;
  SELECT count(*) INTO v_pend FROM reportes_rrhh_celdas
   WHERE reporte_id = p_reporte AND requiere_revision AND revisado_por IS NULL;
  v_estado := CASE WHEN v_pend = 0 THEN 'LISTO' ELSE 'EN_REVISION' END;
  UPDATE reportes_rrhh SET estado = v_estado WHERE id = p_reporte;
  RETURN v_estado;
END;
$$;
REVOKE ALL ON FUNCTION public._rrhh_recalcular_estado(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._rrhh_recalcular_estado(UUID) TO service_role;

-- 6.4 Guardar/regenerar. Conserva las celdas ya revisadas por una persona.
--     p_payload = { sede_id, programa, anio, mes, lapso, parametros, personal:[...],
--                   celdas:[{cedula,fecha,codigo,codigo_auto,requiere_revision,motivo}] }
CREATE OR REPLACE FUNCTION public._rrhh_guardar_reporte(p_payload JSONB, p_usuario UUID, p_elaborado_nombre TEXT DEFAULT NULL, p_elaborado_cargo TEXT DEFAULT NULL)
RETURNS JSON
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_id UUID; v_estado TEXT; v_pend INT;
  v_sede TEXT := p_payload->>'sede_id';
  v_prog TEXT := COALESCE(p_payload->>'programa', '');
  v_anio INT  := (p_payload->>'anio')::int;
  v_mes  INT  := (p_payload->>'mes')::int;
BEGIN
  IF v_sede IS NULL OR NOT EXISTS (SELECT 1 FROM sedes WHERE id = v_sede) THEN
    RETURN json_build_object('ok', false, 'codigo', 'SEDE_INVALIDA', 'mensaje', 'Sede no válida.');
  END IF;

  SELECT id, estado INTO v_id, v_estado FROM reportes_rrhh
   WHERE sede_id = v_sede AND programa = v_prog AND anio = v_anio AND mes = v_mes FOR UPDATE;

  IF v_id IS NOT NULL AND v_estado IN ('AUTORIZADO','ENVIADO','CONFIRMADO') THEN
    RETURN json_build_object('ok', false, 'codigo', 'REPORTE_BLOQUEADO',
      'mensaje', 'El reporte ya fue autorizado y no puede modificarse (instructivo de RRHH).');
  END IF;

  IF v_id IS NULL THEN
    INSERT INTO reportes_rrhh (sede_id, programa, anio, mes, lapso, parametros, personal, generado_por, elaborado_nombre, elaborado_cargo)
    VALUES (v_sede, v_prog, v_anio, v_mes, p_payload->>'lapso',
            COALESCE(p_payload->'parametros', '{}'::jsonb), COALESCE(p_payload->'personal', '[]'::jsonb),
            p_usuario, p_elaborado_nombre, p_elaborado_cargo)
    RETURNING id INTO v_id;
  ELSE
    UPDATE reportes_rrhh SET lapso = p_payload->>'lapso',
           parametros = COALESCE(p_payload->'parametros', parametros),
           personal   = COALESCE(p_payload->'personal', personal),
           generado_en = now(), generado_por = p_usuario,
           elaborado_nombre = COALESCE(p_elaborado_nombre, elaborado_nombre),
           elaborado_cargo  = COALESCE(p_elaborado_cargo,  elaborado_cargo)
     WHERE id = v_id;
    -- Se descartan las celdas automáticas; las que una persona ya revisó se conservan.
    DELETE FROM reportes_rrhh_celdas WHERE reporte_id = v_id AND revisado_por IS NULL;
  END IF;

  INSERT INTO reportes_rrhh_celdas (reporte_id, cedula, fecha, codigo, codigo_auto, requiere_revision, motivo, origen)
  SELECT v_id, c->>'cedula', (c->>'fecha')::date, NULLIF(c->>'codigo',''), NULLIF(c->>'codigo_auto',''),
         COALESCE((c->>'requiere_revision')::boolean, false), c->>'motivo', 'AUTO'
  FROM jsonb_array_elements(COALESCE(p_payload->'celdas', '[]'::jsonb)) c
  ON CONFLICT (reporte_id, cedula, fecha) DO NOTHING;

  v_estado := _rrhh_recalcular_estado(v_id);
  SELECT count(*) INTO v_pend FROM reportes_rrhh_celdas
   WHERE reporte_id = v_id AND requiere_revision AND revisado_por IS NULL;

  RETURN json_build_object('ok', true, 'reporte_id', v_id, 'estado', v_estado, 'pendientes', v_pend);
END;
$$;
REVOKE ALL ON FUNCTION public._rrhh_guardar_reporte(JSONB, UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._rrhh_guardar_reporte(JSONB, UUID, TEXT, TEXT) TO service_role;


-- ── 7. RPCs para usuarios autenticados ──────────────────────────────────────

-- 7.1 Chequeo común de permiso + sede + programa.
CREATE OR REPLACE FUNCTION public._rrhh_acceso_ok(p_sede TEXT, p_programa TEXT, p_permiso TEXT)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT tiene_permiso(auth.uid(), p_permiso)
     AND _rrhh_sede_ok(p_sede)
     -- '' = "todos los programas": usuario_puede_ver_programa('') es true solo si el rol NO
     -- restringe programa; un usuario limitado a un PNF no puede pedir el reporte global.
     AND usuario_puede_ver_programa(COALESCE(p_programa, ''));
$$;
REVOKE ALL ON FUNCTION public._rrhh_acceso_ok(TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._rrhh_acceso_ok(TEXT, TEXT, TEXT) TO authenticated;

-- 7.2 Datos base (para generar en el navegador).
CREATE OR REPLACE FUNCTION public.rrhh_datos_base(p_sede TEXT, p_programa TEXT, p_anio INT, p_mes INT)
RETURNS JSON
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF p_mes NOT BETWEEN 1 AND 12 OR p_anio NOT BETWEEN 2020 AND 2100 THEN
    RETURN json_build_object('ok', false, 'codigo', 'PERIODO_INVALIDO', 'mensaje', 'Mes o año inválido.');
  END IF;
  IF NOT _rrhh_acceso_ok(p_sede, p_programa, 'puedeVerReporteRRHH') THEN
    RETURN json_build_object('ok', false, 'codigo', 'SIN_PERMISO', 'mensaje', 'Sin permiso para generar el reporte de RRHH en esta sede/programa.');
  END IF;
  RETURN json_build_object('ok', true, 'datos', _rrhh_datos_base(p_sede, COALESCE(p_programa, ''), p_anio, p_mes));
END;
$$;
REVOKE ALL ON FUNCTION public.rrhh_datos_base(TEXT, TEXT, INT, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rrhh_datos_base(TEXT, TEXT, INT, INT) TO authenticated;

-- 7.3 Guardar (generar/regenerar) desde el navegador.
CREATE OR REPLACE FUNCTION public.rrhh_guardar_reporte(p_payload JSONB)
RETURNS JSON
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE v_nombre TEXT; v_res JSON;
BEGIN
  IF NOT _rrhh_acceso_ok(p_payload->>'sede_id', p_payload->>'programa', 'puedeVerReporteRRHH') THEN
    RETURN json_build_object('ok', false, 'codigo', 'SIN_PERMISO', 'mensaje', 'Sin permiso para generar el reporte de RRHH en esta sede/programa.');
  END IF;
  SELECT COALESCE(nombre, email) INTO v_nombre FROM user_profiles WHERE id = auth.uid();
  v_res := _rrhh_guardar_reporte(p_payload, auth.uid(), v_nombre, NULL);
  IF (v_res->>'ok')::boolean THEN
    PERFORM log_audit_event('rrhh_reporte_generado', 'reportes_rrhh', v_res->>'reporte_id', p_payload->>'lapso', NULLIF(p_payload->>'programa',''),
      format('Reporte RRHH %s/%s generado (%s excepciones pendientes)', p_payload->>'mes', p_payload->>'anio', v_res->>'pendientes'), NULL, NULL);
  END IF;
  RETURN v_res;
END;
$$;
REVOKE ALL ON FUNCTION public.rrhh_guardar_reporte(JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rrhh_guardar_reporte(JSONB) TO authenticated;

-- 7.4 Leer un reporte completo en un solo json.
CREATE OR REPLACE FUNCTION public.rrhh_obtener_reporte(p_sede TEXT, p_programa TEXT, p_anio INT, p_mes INT)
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
   WHERE sede_id = p_sede AND programa = COALESCE(p_programa, '') AND anio = p_anio AND mes = p_mes;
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
REVOKE ALL ON FUNCTION public.rrhh_obtener_reporte(TEXT, TEXT, INT, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rrhh_obtener_reporte(TEXT, TEXT, INT, INT) TO authenticated;

-- 7.5 Revisar una celda (confirmar o corregir el código automático).
CREATE OR REPLACE FUNCTION public.rrhh_revisar_celda(p_reporte UUID, p_cedula TEXT, p_fecha DATE, p_codigo TEXT, p_nota TEXT DEFAULT NULL)
RETURNS JSON
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE v_r reportes_rrhh; v_c reportes_rrhh_celdas; v_nombre TEXT; v_estado TEXT;
BEGIN
  SELECT * INTO v_r FROM reportes_rrhh WHERE id = p_reporte FOR UPDATE;
  IF NOT FOUND OR NOT _rrhh_acceso_ok(v_r.sede_id, v_r.programa, 'puedeVerReporteRRHH') THEN
    RETURN json_build_object('ok', false, 'codigo', 'SIN_PERMISO', 'mensaje', 'Sin permiso sobre este reporte.');
  END IF;
  IF v_r.estado NOT IN ('BORRADOR','EN_REVISION','LISTO') THEN
    RETURN json_build_object('ok', false, 'codigo', 'REPORTE_BLOQUEADO', 'mensaje', 'El reporte ya fue autorizado y no puede modificarse.');
  END IF;
  IF p_codigo IS NOT NULL AND p_codigo !~ '^(N|0[1-9]|1[0-9]|2[0-2])$' THEN
    RETURN json_build_object('ok', false, 'codigo', 'CODIGO_INVALIDO', 'mensaje', 'Código no válido. Use N o del 01 al 22.');
  END IF;
  IF p_nota IS NOT NULL AND length(p_nota) > 500 THEN
    RETURN json_build_object('ok', false, 'codigo', 'NOTA_LARGA', 'mensaje', 'La nota no puede pasar de 500 caracteres.');
  END IF;
  SELECT * INTO v_c FROM reportes_rrhh_celdas WHERE reporte_id = p_reporte AND cedula = p_cedula AND fecha = p_fecha FOR UPDATE;
  IF NOT FOUND THEN RETURN json_build_object('ok', false, 'codigo', 'CELDA_NO_EXISTE', 'mensaje', 'Esa celda no existe en el reporte.'); END IF;

  SELECT COALESCE(nombre, email) INTO v_nombre FROM user_profiles WHERE id = auth.uid();
  UPDATE reportes_rrhh_celdas
     SET codigo = p_codigo,
         origen = CASE WHEN p_codigo IS NOT DISTINCT FROM codigo_auto THEN 'AUTO' ELSE 'MANUAL' END,
         revisado_por = auth.uid(), revisado_nombre = v_nombre, revisado_en = now(), nota = NULLIF(btrim(p_nota), '')
   WHERE reporte_id = p_reporte AND cedula = p_cedula AND fecha = p_fecha;

  v_estado := _rrhh_recalcular_estado(p_reporte);
  PERFORM log_audit_event('rrhh_celda_revisada', 'reportes_rrhh', p_reporte::text, v_r.lapso, NULLIF(v_r.programa, ''),
    format('%s %s: %s → %s', p_cedula, p_fecha, COALESCE(v_c.codigo, '·'), COALESCE(p_codigo, '·')),
    jsonb_build_object('codigo', v_c.codigo), jsonb_build_object('codigo', p_codigo, 'nota', p_nota));
  RETURN json_build_object('ok', true, 'estado', v_estado);
END;
$$;
REVOKE ALL ON FUNCTION public.rrhh_revisar_celda(UUID, TEXT, DATE, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rrhh_revisar_celda(UUID, TEXT, DATE, TEXT, TEXT) TO authenticated;

-- 7.6 Cambiar de estado. La huella la calcula el SERVIDOR al autorizar.
--     Formato de las líneas = src/utils/rrhh/huella.js: "cedula|fecha|codigo", ordenadas.
CREATE OR REPLACE FUNCTION public.rrhh_cambiar_estado(p_reporte UUID, p_estado TEXT, p_datos JSONB DEFAULT '{}'::jsonb)
RETURNS JSON
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE v_r reportes_rrhh; v_pend INT; v_huella TEXT; v_perfil user_profiles;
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
    SELECT encode(sha256(convert_to(COALESCE(string_agg(l, E'\n' ORDER BY l COLLATE "C"), ''), 'UTF8')), 'hex') INTO v_huella
      FROM (SELECT cedula || '|' || fecha::text || '|' || COALESCE(codigo, '') AS l
              FROM reportes_rrhh_celdas WHERE reporte_id = p_reporte) x;
    UPDATE reportes_rrhh SET estado = 'AUTORIZADO', huella = v_huella, autorizado_por = auth.uid(), autorizado_en = now(),
           autorizado_nombre = COALESCE(NULLIF(btrim(p_datos->>'nombre'), ''), v_perfil.nombre, v_perfil.email),
           autorizado_cargo  = NULLIF(btrim(p_datos->>'cargo'), '')
     WHERE id = p_reporte;
  ELSIF p_estado = 'ENVIADO' THEN
    UPDATE reportes_rrhh SET estado = 'ENVIADO', enviado_en = now() WHERE id = p_reporte;
  ELSE
    UPDATE reportes_rrhh SET estado = 'CONFIRMADO', confirmado_en = now(),
           confirmado_nombre = COALESCE(NULLIF(btrim(p_datos->>'nombre'), ''), 'Dirección de Recursos Humanos')
     WHERE id = p_reporte;
  END IF;

  PERFORM log_audit_event('rrhh_reporte_' || lower(p_estado), 'reportes_rrhh', p_reporte::text, v_r.lapso, NULLIF(v_r.programa, ''),
    format('Reporte RRHH %s/%s → %s', v_r.mes, v_r.anio, p_estado), NULL, NULL);
  RETURN json_build_object('ok', true, 'estado', p_estado, 'huella', v_huella);
END;
$$;
REVOKE ALL ON FUNCTION public.rrhh_cambiar_estado(UUID, TEXT, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rrhh_cambiar_estado(UUID, TEXT, JSONB) TO authenticated;


-- ── 8. Permisos nuevos → rol admin ──────────────────────────────────────────
-- Mismo patrón que 0096 (puedeBorrarAuditoria). Cualquier otro rol (p. ej. el
-- jefe que autoriza, o quien revisa) se configura desde Usuarios → Roles.
UPDATE public.roles
SET permisos = permisos || jsonb_build_object(
  'puedeVerReporteRRHH',         true,
  'puedeAutorizarReporteRRHH',   true,
  'puedeGestionarNovedadesRRHH', true
)
WHERE nombre = 'admin';
