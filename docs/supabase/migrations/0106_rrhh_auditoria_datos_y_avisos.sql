-- ============================================================================
-- 0106_rrhh_auditoria_datos_y_avisos.sql
-- ============================================================================
-- RRHH-1b: correcciones surgidas de auditar el reporte (0105) con datos reales.
--
-- Hallazgos (producción, noviembre 2026, sede Cabimas):
--   1. 8 de 100 docentes con clase NO tenían cédula y _rrhh_datos_base los
--      excluía en silencio (el reporte decía 92 personas y faltaba gente).
--   2. No existía ningún registro QR en el mes: el reporte inventó 748
--      «inasistencias» porque confundía «no hay datos» con «nadie vino».
--      (La lógica de cobertura vive en src/utils/rrhh; acá se guarda el aviso.)
--   3. Un reporte sin celdas pendientes pasaba a LISTO y podía autorizarse aunque
--      tuviera días enteros en blanco → ahora los avisos exigen reconocimiento.
--   4. Al regenerar, celdas ya revisadas de alguien cuya clave cambió (p. ej. le
--      cargaron la cédula) quedaban huérfanas y alteraban la huella.
--
-- Compatibilidad hacia atrás: las firmas de las funciones NO cambian y el cliente
-- anterior sigue funcionando (recibe los docentes sin cédula con una clave
-- sustituta «SIN-CI-<id>»; los datos extra se ignoran).
-- ============================================================================

-- ── 1. Avisos persistidos con el reporte ────────────────────────────────────
ALTER TABLE public.reportes_rrhh
  ADD COLUMN IF NOT EXISTS advertencias JSONB NOT NULL DEFAULT '{}'::jsonb;

COMMENT ON COLUMN public.reportes_rrhh.advertencias IS
  'Huecos en los datos de entrada al generar: {diasSinRegistros[], totalDiasHabiles, sinCedula[], scansHuerfanos[]}. '
  'Si hay alguno, autorizar exige p_datos.reconoce_advertencias = true (queda registrado quién y cuándo).';


-- ── 2. Datos base: ya no se omite a nadie por no tener cédula ───────────────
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


-- ── 3. Guardar: avisos + limpieza de celdas huérfanas ───────────────────────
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
  v_personal JSONB := COALESCE(p_payload->'personal', '[]'::jsonb);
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
    INSERT INTO reportes_rrhh (sede_id, programa, anio, mes, lapso, parametros, personal, advertencias, generado_por, elaborado_nombre, elaborado_cargo)
    VALUES (v_sede, v_prog, v_anio, v_mes, p_payload->>'lapso',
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


-- ── 4. Autorizar: los avisos de datos exigen reconocimiento explícito ───────
CREATE OR REPLACE FUNCTION public.rrhh_cambiar_estado(p_reporte UUID, p_estado TEXT, p_datos JSONB DEFAULT '{}'::jsonb)
RETURNS JSON
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_r reportes_rrhh; v_pend INT; v_huella TEXT; v_perfil user_profiles;
  v_av JSONB; v_n_dias INT; v_n_ci INT; v_n_hu INT;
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
    IF (v_n_dias + v_n_ci + v_n_hu) > 0 AND COALESCE(p_datos->>'reconoce_advertencias', 'false') <> 'true' THEN
      RETURN json_build_object('ok', false, 'codigo', 'ADVERTENCIAS_SIN_RECONOCER',
        'mensaje', format('El reporte tiene avisos sin reconocer: %s días sin registros QR, %s docentes sin cédula, %s registros con cédula desconocida.',
                          v_n_dias, v_n_ci, v_n_hu));
    END IF;

    SELECT encode(sha256(convert_to(COALESCE(string_agg(l, E'\n' ORDER BY l COLLATE "C"), ''), 'UTF8')), 'hex') INTO v_huella
      FROM (SELECT cedula || '|' || fecha::text || '|' || COALESCE(codigo, '') AS l
              FROM reportes_rrhh_celdas WHERE reporte_id = p_reporte) x;
    UPDATE reportes_rrhh SET estado = 'AUTORIZADO', huella = v_huella, autorizado_por = auth.uid(), autorizado_en = now(),
           autorizado_nombre = COALESCE(NULLIF(btrim(p_datos->>'nombre'), ''), v_perfil.nombre, v_perfil.email),
           autorizado_cargo  = NULLIF(btrim(p_datos->>'cargo'), ''),
           advertencias = CASE WHEN (v_n_dias + v_n_ci + v_n_hu) > 0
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
      || CASE WHEN p_estado = 'AUTORIZADO' AND (COALESCE(v_n_dias,0) + COALESCE(v_n_ci,0) + COALESCE(v_n_hu,0)) > 0
              THEN format(' (avisos reconocidos: %s días sin registros, %s sin cédula, %s cédulas desconocidas)', v_n_dias, v_n_ci, v_n_hu)
              ELSE '' END,
    NULL, NULL);
  RETURN json_build_object('ok', true, 'estado', p_estado, 'huella', v_huella);
END;
$$;
REVOKE ALL ON FUNCTION public.rrhh_cambiar_estado(UUID, TEXT, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rrhh_cambiar_estado(UUID, TEXT, JSONB) TO authenticated;
