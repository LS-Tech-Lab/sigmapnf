-- 0114_endurecimiento_seguridad.sql
-- Fixes de la auditoría de seguridad (H-01 a H-07 y H-09).
-- Rollback: restaurar las definiciones previas (0100/0111/0113 y anteriores) y volver a
-- conceder EXECUTE donde se revoca.
-- NO incluido (requiere decisión): H-08 (rrhh_revisar_celda con permiso de "ver") y la
-- lista blanca de cédulas en registrar_asistencia (choca con el flujo de cédulas sin vincular).

-- ── H-01 (crítica): sede_id y programa no editables por el propio usuario ──────────────
CREATE OR REPLACE FUNCTION public.proteger_columnas_sensibles_user_profiles()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT tiene_permiso(auth.uid(), 'puedeGestionarUsuarios') THEN
    IF NEW.rol IS DISTINCT FROM OLD.rol
       OR NEW.activo IS DISTINCT FROM OLD.activo
       OR NEW.creado_por IS DISTINCT FROM OLD.creado_por
       OR NEW.sede_id IS DISTINCT FROM OLD.sede_id
       OR NEW.programa IS DISTINCT FROM OLD.programa THEN
      RAISE EXCEPTION
        'No tienes permiso para modificar los campos rol, activo, sede_id, programa o creado_por.';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

-- ── H-02 (alta): get_audit_logs respeta la RLS de audit_logs ───────────────────────────
ALTER FUNCTION public.get_audit_logs(integer, integer, text, text, text, text) SECURITY INVOKER;

-- ── Auxiliar de límite de peticiones (solo la usan funciones SECURITY DEFINER) ─────────
CREATE OR REPLACE FUNCTION public._scan_limit(p_key text, p_max integer, p_ventana_min integer)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_int INTEGER;
BEGIN
  INSERT INTO public.scan_rate_limit AS s (device_fingerprint, intentos, ventana_inicio, veces_bloqueado, bloqueado_hasta)
  VALUES (p_key, 1, now(), 0, NULL)
  ON CONFLICT (device_fingerprint) DO UPDATE
    SET intentos = CASE WHEN s.ventana_inicio < now() - make_interval(mins => p_ventana_min)
                        THEN 1 ELSE s.intentos + 1 END,
        ventana_inicio = CASE WHEN s.ventana_inicio < now() - make_interval(mins => p_ventana_min)
                              THEN now() ELSE s.ventana_inicio END
  RETURNING intentos INTO v_int;
  RETURN v_int <= p_max;
END;
$function$;
REVOKE ALL ON FUNCTION public._scan_limit(text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._scan_limit(text, integer, integer) TO service_role;

-- ── H-03 (alta): registrar_asistencia ──────────────────────────────────────────────────
-- Límite siempre activo (clave '#sh:<token>' si no hay huella; las huellas que empiezan
-- por '#' se descartan para evitar colisión), tope por sesión QR, entradas acotadas y
-- nombre sin caracteres de control.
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
BEGIN
  v_fp := NULLIF(left(btrim(COALESCE(p_device_fingerprint, '')), 128), '');
  IF v_fp LIKE '#%' THEN v_fp := NULL; END IF;
  v_clave  := COALESCE(v_fp, '#sh:' || COALESCE(p_token::text, 'null'));
  v_ced    := left(btrim(COALESCE(p_cedula_docente, '')), 20);
  v_nombre := left(regexp_replace(btrim(COALESCE(p_nombre_docente, '')), '[[:cntrl:]]', '', 'g'), 150);

  -- ── RATE LIMITING (siempre activo) ──────────────────────────────────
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

  -- ── Validar entradas ─────────────────────────────────────────────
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
      'mensaje', 'Debes indicar tu cédula.'
    );
  END IF;

  -- ── a) Buscar sesión por token ───────────────────────────────────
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

  -- ── b) Verificar que la sesión esté activa ───────────────────────
  IF NOT v_session.activa THEN
    RETURN json_build_object(
      'ok',      false,
      'codigo',  'SESION_INACTIVA',
      'mensaje', 'Esta sesión fue cerrada por el administrador. '
                 || 'Pide al operador que abra una nueva sesión QR.'
    );
  END IF;

  -- ── c) Verificar que el token no haya expirado ───────────────────
  IF now() > v_session.expires_at THEN
    RETURN json_build_object(
      'ok',      false,
      'codigo',  'TOKEN_EXPIRADO',
      'mensaje', 'El código QR ha expirado. El administrador debe generar uno nuevo.'
    );
  END IF;

  -- ── d) Verificar que la sesión es de HOY en Venezuela ────────────
  IF v_session.fecha <> v_hoy THEN
    RETURN json_build_object(
      'ok',      false,
      'codigo',  'SESION_FECHA_INVALIDA',
      'mensaje', 'Este código QR corresponde a una sesión de otro día y no puede usarse hoy.'
    );
  END IF;

  -- ── d2) Tope por sesión QR (no depende de la huella del cliente) ──
  IF NOT public._scan_limit('#tok:' || v_session.id::text, MAX_POR_SESION, 60) THEN
    RETURN json_build_object(
      'ok',      false,
      'codigo',  'RATE_LIMIT',
      'mensaje', 'Demasiados intentos en esta sesión. Avisa al administrador.'
    );
  END IF;

  -- ── e) Detectar device_fingerprint duplicado en OTRA cédula ──────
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

  -- ── f) Si es SALIDA, exigir ENTRADA previa el mismo día EN LA MISMA SEDE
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

  -- ── g) Insertar asistencia (sede_id siempre heredado de la sesión) ─
  INSERT INTO asistencias_diarias (
    cedula_docente, nombre_docente, fecha, turno, programa,
    qr_session_id, device_fingerprint, tipo, sede_id
  )
  VALUES (
    v_ced, v_nombre, v_session.fecha, v_session.turno,
    v_session.programa, v_session.id, v_fp, p_tipo,
    v_session.sede_id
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

  -- ── h) Armar horario del día ──────────────────────────────────────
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

-- ── H-04 (media): buscar_docente_scan solo con sesión vigente y con límite ─────────────
CREATE OR REPLACE FUNCTION public.buscar_docente_scan(p_token uuid, p_cedula text)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_sede_id TEXT;
  v_nombre  TEXT;
  v_ced     TEXT := left(btrim(COALESCE(p_cedula, '')), 20);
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

-- ── H-05 (media): log_login_fallido normaliza, acota y limita el crecimiento ───────────
-- Limitación conocida: el bloqueo por correo sigue pudiendo provocarlo un tercero.
CREATE OR REPLACE FUNCTION public.log_login_fallido(p_email text, p_user_agent text DEFAULT NULL::text, p_motivo text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_email TEXT := left(lower(btrim(COALESCE(p_email, ''))), 254);
BEGIN
  IF v_email = '' THEN RETURN; END IF;

  IF (SELECT count(*) FROM public.login_attempts
       WHERE created_at > now() - interval '1 minute') >= 300 THEN
    RETURN;
  END IF;

  IF (SELECT count(*) FROM public.login_attempts
       WHERE email = v_email AND created_at > now() - interval '15 minutes') >= 20 THEN
    RETURN;
  END IF;

  INSERT INTO public.login_attempts (email, user_agent, motivo)
  VALUES (v_email, left(p_user_agent, 300), left(p_motivo, 200));
END;
$function$;

-- ── H-06 (media): funciones de mantenimiento y límites ─────────────────────────────────
REVOKE EXECUTE ON FUNCTION public.limpiar_sesiones_expiradas() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.registrar_csp_report_rate_limit(text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.registrar_admin_action_rate_limit(p_actor_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  MAX_INTENTOS     CONSTANT INTEGER := 10;
  VENTANA_SEG      CONSTANT INTEGER := 60;
  v_actor          UUID := COALESCE(auth.uid(), p_actor_id);  -- con sesión, siempre el propio usuario
  v_intentos_act   INTEGER;
  v_ventana_inicio TIMESTAMPTZ;
BEGIN
  DELETE FROM public.admin_actions_rate_limit
  WHERE ventana_inicio < now() - (VENTANA_SEG || ' seconds')::INTERVAL;

  INSERT INTO public.admin_actions_rate_limit (actor_id, intentos, ventana_inicio)
  VALUES (v_actor, 1, now())
  ON CONFLICT (actor_id) DO UPDATE
    SET intentos = CASE
          WHEN admin_actions_rate_limit.ventana_inicio < now() - (VENTANA_SEG || ' seconds')::INTERVAL
          THEN 1
          ELSE admin_actions_rate_limit.intentos + 1
        END,
        ventana_inicio = CASE
          WHEN admin_actions_rate_limit.ventana_inicio < now() - (VENTANA_SEG || ' seconds')::INTERVAL
          THEN now()
          ELSE admin_actions_rate_limit.ventana_inicio
        END
  RETURNING intentos, ventana_inicio INTO v_intentos_act, v_ventana_inicio;

  IF v_intentos_act > MAX_INTENTOS THEN
    RETURN jsonb_build_object(
      'permitido',        false,
      'intentos',         v_intentos_act,
      'reintentar_en_seg', GREATEST(0, VENTANA_SEG - EXTRACT(EPOCH FROM (now() - v_ventana_inicio))::INTEGER)
    );
  END IF;

  RETURN jsonb_build_object('permitido', true, 'intentos', v_intentos_act, 'reintentar_en_seg', 0);
END;
$function$;

CREATE OR REPLACE FUNCTION public.asegurar_particion_lapso(p_lapso text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_part_name TEXT;
BEGIN
  IF p_lapso IS NULL THEN
    RETURN;
  END IF;

  IF p_lapso !~ '^[0-9]{1,2}-[0-9]{4}$' THEN
    RAISE EXCEPTION 'Lapso con formato no válido.';
  END IF;

  IF auth.uid() IS NOT NULL AND NOT (
       tiene_permiso(auth.uid(), 'puedeGestionarTrimestres')
    OR tiene_permiso(auth.uid(), 'puedeImportarExcel')
    OR tiene_permiso(auth.uid(), 'puedeEditarHorarios')
    OR tiene_permiso(auth.uid(), 'puedeRestaurarBackup')
  ) THEN
    RAISE EXCEPTION 'No tienes permiso para crear particiones de horarios.';
  END IF;

  v_part_name := 'horarios_lapso_' || REPLACE(p_lapso, '-', '_');

  IF NOT EXISTS (
    SELECT 1 FROM pg_class
    WHERE relname = v_part_name
      AND relnamespace = 'public'::regnamespace
  ) THEN
    EXECUTE format(
      'CREATE TABLE public.%I PARTITION OF public.horarios FOR VALUES IN (%L)',
      v_part_name, p_lapso
    );
    PERFORM public._aplicar_rls_horarios(v_part_name);
  END IF;
END;
$function$;

-- ── H-07 (media): horario_docente_hoy solo lo usa registrar_asistencia (definer) ───────
REVOKE EXECUTE ON FUNCTION public.horario_docente_hoy(text, text, text) FROM PUBLIC, anon, authenticated;

-- ── H-09 (baja): superficie pública y search_path ──────────────────────────────────────
REVOKE EXECUTE ON FUNCTION public.tiene_permiso(uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.usuario_puede_ver_sede(text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public._autocompletar_sede_id() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.proteger_columnas_sensibles_user_profiles() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.proteger_roles_sistema() FROM PUBLIC, anon, authenticated;

DO $$
DECLARE r RECORD;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN ('_aplicar_rls_horarios','_crear_particion_lapso','fecha_hoy_ve',
                        'horarios_resolver_docente_materia','parse_clase','parse_rango_hora',
                        'renombrar_docente','renombrar_materia','set_updated_at','time_to_min',
                        'unificar_docente','unificar_materia','update_user_profiles_timestamp')
      AND NOT EXISTS (SELECT 1 FROM unnest(COALESCE(p.proconfig, '{}'::text[])) c WHERE c LIKE 'search_path=%')
  LOOP
    EXECUTE format('ALTER FUNCTION %s SET search_path = public', r.sig);
  END LOOP;
END $$;
