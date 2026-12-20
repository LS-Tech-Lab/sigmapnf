-- 0116_avisos_dispositivo_qr.sql
-- Detección (no bloqueo) de suplantación en el escaneo QR, normalización de la cédula en
-- registrar_asistencia / buscar_docente_scan y cierre de sesiones QR vencidas.
-- Rollback: DROP FUNCTION rrhh_alertas_dispositivo; DROP COLUMN alerta_dispositivo;
--           cron.unschedule('cerrar-qr-vencidos'); restaurar registrar_asistencia y
--           buscar_docente_scan desde 0114.

-- ── Columna de aviso por registro ──────────────────────────────────────────────────────
ALTER TABLE public.asistencias_diarias
  ADD COLUMN IF NOT EXISTS alerta_dispositivo text;

ALTER TABLE public.asistencias_diarias
  DROP CONSTRAINT IF EXISTS asistencias_alerta_dispositivo_chk;
ALTER TABLE public.asistencias_diarias
  ADD CONSTRAINT asistencias_alerta_dispositivo_chk
  CHECK (alerta_dispositivo IS NULL
         OR alerta_dispositivo IN ('SIN_HUELLA', 'HUELLA_COMPARTIDA', 'DISPOSITIVO_NUEVO'));

CREATE INDEX IF NOT EXISTS idx_asistencias_huella
  ON public.asistencias_diarias (device_fingerprint)
  WHERE device_fingerprint IS NOT NULL;

-- ── registrar_asistencia v3 ────────────────────────────────────────────────────────────
-- Cambios respecto a 0114:
--  * La cédula se normaliza a dígitos (igual que el trigger de la tabla) ANTES de comparar,
--    así SALIDA y DEVICE_DUPLICADO ya no fallan con entradas como "V-12345678".
--  * Sin huella: no se rechaza (no puedo confirmar que ningún flujo, p. ej. la cola sin
--    conexión, la omita), pero se marca SIN_HUELLA y el límite de intentos pasa a ser por
--    cédula y sesión, no por sesión completa.
--  * Avisos: HUELLA_COMPARTIDA (ese dispositivo ya marcó a otra cédula) y DISPOSITIVO_NUEVO
--    (la cédula ya tenía dispositivos y este es distinto). No bloquean el registro.
CREATE OR REPLACE FUNCTION public.registrar_asistencia(p_token uuid, p_cedula_docente text, p_nombre_docente text, p_device_fingerprint text DEFAULT NULL::text, p_tipo text DEFAULT 'ENTRADA'::text)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_session         qr_sessions%ROWTYPE;
  v_device_usado    TEXT;
  v_nuevo_id        UUID;
  v_tiene_entrada   BOOLEAN;
  v_dia_semana      TEXT;
  v_horario_hoy     JSON;
  v_hoy             DATE := fecha_hoy_ve();

  MAX_INTENTOS      CONSTANT INTEGER     := 10;
  VENTANA_MIN       CONSTANT INTEGER     := 60;
  TECHO_BLOQUEO_MIN CONSTANT INTEGER     := 60;
  MAX_POR_SESION    CONSTANT INTEGER     := 1000;
  v_intentos_act    INTEGER;
  v_bloqueado_hasta TIMESTAMPTZ;
  v_veces_bloqueado INTEGER;
  v_min_restantes   INTEGER;
  v_fp              TEXT;
  v_clave           TEXT;
  v_ced             TEXT;
  v_nombre          TEXT;
  v_alerta          TEXT;
BEGIN
  v_fp := NULLIF(left(btrim(COALESCE(p_device_fingerprint, '')), 128), '');
  IF v_fp LIKE '#%' THEN v_fp := NULL; END IF;
  v_ced    := regexp_replace(left(COALESCE(p_cedula_docente, ''), 40), '[^0-9]', '', 'g');
  v_clave  := COALESCE(v_fp, '#sh:' || COALESCE(p_token::text, 'null') || ':' || v_ced);
  v_nombre := left(regexp_replace(btrim(COALESCE(p_nombre_docente, '')), '[[:cntrl:]]', '', 'g'), 150);

  DELETE FROM public.scan_rate_limit
  WHERE ventana_inicio < now() - interval '24 hours'
    AND (bloqueado_hasta IS NULL OR bloqueado_hasta < now() - interval '24 hours');

  INSERT INTO public.scan_rate_limit AS srl
    (device_fingerprint, intentos, ventana_inicio, veces_bloqueado, bloqueado_hasta)
  VALUES
    (v_clave, 1, now(), 0, NULL)
  ON CONFLICT (device_fingerprint) DO UPDATE
    SET intentos = CASE
          WHEN srl.bloqueado_hasta IS NOT NULL AND now() < srl.bloqueado_hasta
            THEN srl.intentos
          WHEN srl.ventana_inicio < now() - (VENTANA_MIN || ' minutes')::INTERVAL
            THEN 1
          ELSE srl.intentos + 1
        END,
        ventana_inicio = CASE
          WHEN srl.bloqueado_hasta IS NOT NULL AND now() < srl.bloqueado_hasta
            THEN srl.ventana_inicio
          WHEN srl.ventana_inicio < now() - (VENTANA_MIN || ' minutes')::INTERVAL
            THEN now()
          ELSE srl.ventana_inicio
        END,
        veces_bloqueado = CASE
          WHEN srl.bloqueado_hasta IS NOT NULL AND now() < srl.bloqueado_hasta
            THEN srl.veces_bloqueado
          WHEN srl.bloqueado_hasta IS NOT NULL
               AND srl.bloqueado_hasta < now() - interval '24 hours'
            THEN 0
          ELSE srl.veces_bloqueado
        END
  RETURNING intentos, veces_bloqueado, bloqueado_hasta
    INTO v_intentos_act, v_veces_bloqueado, v_bloqueado_hasta;

  IF v_bloqueado_hasta IS NOT NULL AND now() < v_bloqueado_hasta THEN
    v_min_restantes := CEIL(EXTRACT(EPOCH FROM (v_bloqueado_hasta - now())) / 60);
    RETURN json_build_object(
      'ok',      false,
      'codigo',  'RATE_LIMIT',
      'mensaje', 'Demasiados intentos desde este dispositivo. Intenta de nuevo en '
                 || GREATEST(v_min_restantes, 1) || ' minuto(s).'
    );
  END IF;

  IF v_intentos_act > MAX_INTENTOS THEN
    UPDATE public.scan_rate_limit
    SET veces_bloqueado = veces_bloqueado + 1,
        bloqueado_hasta = now() + (LEAST(TECHO_BLOQUEO_MIN, POWER(2, veces_bloqueado + 1))::text || ' minutes')::INTERVAL
    WHERE device_fingerprint = v_clave
    RETURNING bloqueado_hasta INTO v_bloqueado_hasta;

    v_min_restantes := CEIL(EXTRACT(EPOCH FROM (v_bloqueado_hasta - now())) / 60);
    RETURN json_build_object(
      'ok',      false,
      'codigo',  'RATE_LIMIT',
      'mensaje', 'Demasiados intentos desde este dispositivo. Intenta de nuevo en '
                 || GREATEST(v_min_restantes, 1) || ' minuto(s).'
    );
  END IF;

  IF p_tipo IS NULL OR p_tipo NOT IN ('ENTRADA', 'SALIDA') THEN
    RETURN json_build_object(
      'ok',      false,
      'codigo',  'TIPO_INVALIDO',
      'mensaje', 'El tipo de registro debe ser ENTRADA o SALIDA.'
    );
  END IF;

  IF v_ced = '' THEN
    RETURN json_build_object(
      'ok',      false,
      'codigo',  'CEDULA_INVALIDA',
      'mensaje', 'Debes indicar tu cédula (solo números).'
    );
  END IF;

  SELECT * INTO v_session
  FROM   qr_sessions
  WHERE  token = p_token
  LIMIT  1;

  IF NOT FOUND THEN
    RETURN json_build_object(
      'ok',      false,
      'codigo',  'TOKEN_INVALIDO',
      'mensaje', 'El código QR no es válido. Solicita uno nuevo al administrador.'
    );
  END IF;

  IF NOT v_session.activa THEN
    RETURN json_build_object(
      'ok',      false,
      'codigo',  'SESION_INACTIVA',
      'mensaje', 'Esta sesión fue cerrada por el administrador. '
                 || 'Pide al operador que abra una nueva sesión QR.'
    );
  END IF;

  IF now() > v_session.expires_at THEN
    RETURN json_build_object(
      'ok',      false,
      'codigo',  'TOKEN_EXPIRADO',
      'mensaje', 'El código QR ha expirado. El administrador debe generar uno nuevo.'
    );
  END IF;

  IF v_session.fecha <> v_hoy THEN
    RETURN json_build_object(
      'ok',      false,
      'codigo',  'SESION_FECHA_INVALIDA',
      'mensaje', 'Este código QR corresponde a una sesión de otro día y no puede usarse hoy.'
    );
  END IF;

  IF NOT public._scan_limit('#tok:' || v_session.id::text, MAX_POR_SESION, 60) THEN
    RETURN json_build_object(
      'ok',      false,
      'codigo',  'RATE_LIMIT',
      'mensaje', 'Demasiados intentos en esta sesión. Avisa al administrador.'
    );
  END IF;

  IF v_fp IS NOT NULL THEN
    SELECT ad.cedula_docente INTO v_device_usado
    FROM   asistencias_diarias ad
    WHERE  ad.qr_session_id      = v_session.id
      AND  ad.device_fingerprint = v_fp
      AND  ad.cedula_docente    <> v_ced
    LIMIT  1;

    IF FOUND THEN
      RETURN json_build_object(
        'ok',      false,
        'codigo',  'DEVICE_DUPLICADO',
        'mensaje', 'Este dispositivo ya fue utilizado para registrar la asistencia de otro docente en esta sesión.'
      );
    END IF;
  END IF;

  IF p_tipo = 'SALIDA' THEN
    SELECT EXISTS (
      SELECT 1 FROM asistencias_diarias
      WHERE cedula_docente = v_ced
        AND fecha          = v_session.fecha
        AND sede_id        = v_session.sede_id
        AND tipo           = 'ENTRADA'
    ) INTO v_tiene_entrada;

    IF NOT v_tiene_entrada THEN
      RETURN json_build_object(
        'ok',      false,
        'codigo',  'SIN_ENTRADA_PREVIA',
        'mensaje', 'No se encontró un registro de entrada hoy. Marca tu entrada antes de marcar la salida.'
      );
    END IF;
  END IF;

  -- ── Avisos de dispositivo (no bloquean; llegan a la bandeja de excepciones) ──────────
  IF v_fp IS NULL THEN
    v_alerta := 'SIN_HUELLA';
  ELSIF EXISTS (
          SELECT 1 FROM asistencias_diarias
          WHERE device_fingerprint = v_fp AND cedula_docente <> v_ced) THEN
    v_alerta := 'HUELLA_COMPARTIDA';
  ELSIF EXISTS (
          SELECT 1 FROM asistencias_diarias
          WHERE cedula_docente = v_ced AND device_fingerprint IS NOT NULL)
        AND NOT EXISTS (
          SELECT 1 FROM asistencias_diarias
          WHERE cedula_docente = v_ced AND device_fingerprint = v_fp) THEN
    v_alerta := 'DISPOSITIVO_NUEVO';
  END IF;

  INSERT INTO asistencias_diarias (
    cedula_docente, nombre_docente, fecha, turno, programa,
    qr_session_id, device_fingerprint, tipo, sede_id, alerta_dispositivo
  )
  VALUES (
    v_ced, v_nombre, v_session.fecha, v_session.turno,
    v_session.programa, v_session.id, v_fp, p_tipo,
    v_session.sede_id, v_alerta
  )
  ON CONFLICT (sede_id, cedula_docente, fecha, tipo) DO NOTHING
  RETURNING id INTO v_nuevo_id;

  IF v_nuevo_id IS NULL THEN
    RETURN json_build_object(
      'ok',      false,
      'codigo',  CASE WHEN p_tipo = 'SALIDA' THEN 'YA_REGISTRADO_SALIDA' ELSE 'YA_REGISTRADO' END,
      'mensaje', CASE WHEN p_tipo = 'SALIDA'
                       THEN 'Tu salida ya fue registrada hoy.'
                       ELSE 'Tu entrada ya fue registrada hoy.' END
    );
  END IF;

  v_dia_semana := CASE EXTRACT(ISODOW FROM v_session.fecha)::int
                    WHEN 1 THEN 'LUNES'   WHEN 2 THEN 'MARTES'
                    WHEN 3 THEN 'MIÉRCOLES' WHEN 4 THEN 'JUEVES'
                    WHEN 5 THEN 'VIERNES' WHEN 6 THEN 'SÁBADO'
                    ELSE 'DOMINGO'
                  END;

  v_horario_hoy := horario_docente_hoy(v_ced, v_dia_semana, v_session.sede_id);

  RETURN json_build_object(
    'ok',            true,
    'tipo',          p_tipo,
    'mensaje',       CASE WHEN p_tipo = 'SALIDA'
                           THEN 'Salida registrada correctamente. ¡Hasta pronto!'
                           ELSE 'Entrada registrada correctamente. ¡Buen día!' END,
    'asistencia_id', v_nuevo_id,
    'dia_semana',    v_dia_semana,
    'horario_hoy',   v_horario_hoy
  );
END;
$function$;

-- ── buscar_docente_scan: misma normalización de cédula ─────────────────────────────────
CREATE OR REPLACE FUNCTION public.buscar_docente_scan(p_token uuid, p_cedula text)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_sede_id TEXT;
  v_nombre  TEXT;
  v_ced     TEXT := regexp_replace(left(COALESCE(p_cedula, ''), 40), '[^0-9]', '', 'g');
BEGIN
  SELECT sede_id INTO v_sede_id
  FROM   qr_sessions
  WHERE  token = p_token
    AND  activa
    AND  now() <= expires_at
    AND  fecha = fecha_hoy_ve()
  LIMIT  1;

  IF v_sede_id IS NULL OR v_ced = '' THEN
    RETURN json_build_object('encontrado', false);
  END IF;

  IF NOT public._scan_limit('#bus:' || p_token::text, 300, 60) THEN
    RETURN json_build_object('encontrado', false, 'codigo', 'RATE_LIMIT');
  END IF;

  SELECT nombre_raw INTO v_nombre
  FROM   docentes
  WHERE  cedula = v_ced AND sede_id = v_sede_id
  LIMIT  1;

  IF v_nombre IS NOT NULL THEN
    RETURN json_build_object('encontrado', true, 'nombre', v_nombre, 'fuente', 'docentes');
  END IF;

  SELECT nombre INTO v_nombre
  FROM   personal_admin
  WHERE  cedula = v_ced AND sede_id = v_sede_id AND activo
  LIMIT  1;

  IF v_nombre IS NOT NULL THEN
    RETURN json_build_object('encontrado', true, 'nombre', v_nombre, 'fuente', 'personal_admin');
  END IF;

  SELECT nombre_docente INTO v_nombre
  FROM   asistencias_diarias
  WHERE  cedula_docente = v_ced
    AND  sede_id        = v_sede_id
    AND  nombre_docente IS NOT NULL
  ORDER  BY fecha DESC, hora_registro DESC
  LIMIT  1;

  IF v_nombre IS NOT NULL THEN
    RETURN json_build_object('encontrado', true, 'nombre', v_nombre, 'fuente', 'asistencias_diarias');
  END IF;

  RETURN json_build_object('encontrado', false);
END;
$function$;

-- ── Lectura de avisos para la bandeja de excepciones de RRHH ───────────────────────────
CREATE OR REPLACE FUNCTION public.rrhh_alertas_dispositivo(p_sede text, p_desde date, p_hasta date)
 RETURNS TABLE (
   id uuid, fecha date, tipo text, hora_registro timestamptz,
   cedula text, nombre text, alerta text, detalle text
 )
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF p_desde IS NULL OR p_hasta IS NULL OR p_hasta < p_desde OR p_hasta - p_desde > 62 THEN
    RAISE EXCEPTION 'Rango de fechas no válido (máximo 62 días).';
  END IF;

  IF NOT (tiene_permiso(auth.uid(), 'puedeVerReporteRRHH') AND _rrhh_sede_ok(p_sede)) THEN
    RAISE EXCEPTION 'No tienes permiso para ver los avisos de asistencia de esta sede.';
  END IF;

  RETURN QUERY
  SELECT ad.id, ad.fecha, ad.tipo, ad.hora_registro,
         ad.cedula_docente, ad.nombre_docente, ad.alerta_dispositivo,
         CASE ad.alerta_dispositivo
           WHEN 'HUELLA_COMPARTIDA' THEN
             'Este dispositivo se ha usado con '
             || (SELECT count(DISTINCT x.cedula_docente) FROM asistencias_diarias x
                 WHERE x.device_fingerprint = ad.device_fingerprint
                   AND x.cedula_docente <> ad.cedula_docente)
             || ' cédula(s) distinta(s).'
           WHEN 'DISPOSITIVO_NUEVO' THEN
             'Primera vez que esta cédula marca desde este dispositivo.'
           WHEN 'SIN_HUELLA' THEN
             'El registro llegó sin huella de dispositivo.'
         END
  FROM asistencias_diarias ad
  WHERE ad.sede_id = p_sede
    AND ad.fecha BETWEEN p_desde AND p_hasta
    AND ad.alerta_dispositivo IS NOT NULL
    AND usuario_puede_ver_programa(COALESCE(ad.programa, ''))
  ORDER BY ad.fecha, ad.hora_registro;
END;
$function$;

REVOKE ALL ON FUNCTION public.rrhh_alertas_dispositivo(text, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rrhh_alertas_dispositivo(text, date, date) TO authenticated, service_role;

-- ── Sesiones QR vencidas que quedaban marcadas como activas ────────────────────────────
UPDATE public.qr_sessions SET activa = false WHERE activa AND expires_at < now();

DO $$
BEGIN
  IF to_regclass('cron.job') IS NOT NULL THEN
    PERFORM cron.schedule(
      'cerrar-qr-vencidos',
      '*/15 * * * *',
      'UPDATE public.qr_sessions SET activa = false WHERE activa AND expires_at < now()'
    );
  END IF;
END $$;
