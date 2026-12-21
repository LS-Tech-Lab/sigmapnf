-- 0117_privilegios_minimos_y_admin.sql
-- Cierre de la auditoría de seguridad del lado de la base de datos.
--   A. Privilegios mínimos sobre tablas (la RLS deja de ser la única barrera) y valores por defecto.
--   B. Funciones auxiliares de administración que no debe poder llamar nadie desde la API.
--   C. admin_reset_user_password / admin_upsert_user_profile / admin_set_user_programas: misma
--      jerarquía admin y mismo alcance por sede (SEDE-12) que ya tienen sus funciones hermanas.
--   D. buscar_docente_scan: ya no devuelve nombres tomados de asistencias previas (los escribe cada
--      persona al escanear; alguien podía dejar un nombre falso para una cédula ajena).
--
-- Rollback: GRANT de vuelta lo que se revoca (ver cada sección) y restaurar las funciones desde 0116
-- y las migraciones de administración anteriores.
--
-- IMPORTANTE para migraciones futuras: desde esta migración, las tablas nuevas ya NO son accesibles
-- por `anon` y las funciones nuevas ya NO son ejecutables por `anon` ni por PUBLIC. Si una función
-- debe llamarse sin sesión (como las del escaneo QR), hay que hacer GRANT EXECUTE ... TO anon de
-- forma explícita.

-- ── A. Privilegios mínimos ─────────────────────────────────────────────────────────────
DO $$
DECLARE r RECORD;
BEGIN
  FOR r IN
    SELECT c.oid::regclass AS rel
    FROM pg_class c
    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r','p','v','m','f')
  LOOP
    -- Sin sesión no se toca ninguna tabla directamente (las políticas RLS ya eran solo para authenticated).
    EXECUTE format('REVOKE ALL ON %s FROM anon', r.rel);
    -- Con sesión, TRUNCATE/REFERENCES/TRIGGER no sirven a la app y TRUNCATE no pasa por la RLS.
    EXECUTE format('REVOKE TRUNCATE, REFERENCES, TRIGGER ON %s FROM authenticated', r.rel);
  END LOOP;
END $$;

-- Respaldos temporales con datos personales: ni anon ni authenticated (RLS activa y sin políticas, pero
-- la barrera de privilegios no debe depender de eso). No se borran: ver nota de la entrega.
DO $$
DECLARE r RECORD;
BEGIN
  FOR r IN SELECT c.oid::regclass AS rel FROM pg_class c
           WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname LIKE 'bak\_%' ESCAPE '\'
  LOOP
    EXECUTE format('REVOKE ALL ON %s FROM anon, authenticated', r.rel);
  END LOOP;
END $$;

-- Valores por defecto para lo que se cree de ahora en adelante con el rol de las migraciones.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON TABLES FROM anon;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE TRUNCATE, REFERENCES, TRIGGER ON TABLES FROM authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM anon;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

-- ── B. Auxiliares de administración: solo para el servidor y otras funciones SECURITY DEFINER ─
-- (el cliente no las llama; ninguna política ni trigger las usa; `admin_caller_es_admin` se queda
--  porque la política de logs_diagnostico la evalúa con los permisos del usuario)
REVOKE EXECUTE ON FUNCTION public.admin_caller_puede_gestionar_usuarios(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.admin_quedaria_sin_gestion(uuid, text, boolean) FROM PUBLIC, anon, authenticated;

-- ── C. Administración de usuarios ──────────────────────────────────────────────────────
-- C1. Resetear contraseña: protege a las cuentas admin y rechaza contraseña nula.
CREATE OR REPLACE FUNCTION public.admin_reset_user_password(p_user_id uuid, p_password text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth', 'extensions'
AS $function$
DECLARE
  v_sede_target TEXT;
  v_rol_target  TEXT;
BEGIN
  IF NOT admin_caller_puede_gestionar_usuarios(auth.uid()) THEN
    RAISE EXCEPTION 'No tienes permiso para gestionar usuarios.';
  END IF;

  IF p_password IS NULL OR length(p_password) < 8 THEN
    RAISE EXCEPTION 'La contraseña debe tener al menos 8 caracteres.';
  END IF;

  SELECT sede_id, rol INTO v_sede_target, v_rol_target FROM user_profiles WHERE id = p_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Usuario no encontrado.';
  END IF;

  -- SEDE-12: mismo criterio. Antes cualquiera con permiso de gestión
  -- podía resetear la contraseña de un usuario de OTRA sede.
  IF NOT usuario_puede_ver_sede(v_sede_target) THEN
    RAISE EXCEPTION 'No tienes permiso para gestionar usuarios de esa sede.';
  END IF;

  -- Jerarquía admin (igual que admin_delete_user y admin_toggle_user_activo): sin esto, quien
  -- tuviera el permiso de gestionar usuarios podía tomar el control de una cuenta admin.
  IF v_rol_target = 'admin' AND NOT admin_caller_es_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Solo una cuenta con rol admin puede resetear la contraseña de otra cuenta admin.';
  END IF;

  UPDATE auth.users
  SET encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf')),
      updated_at         = now()
  WHERE id = p_user_id;
END;
$function$;

-- C2. Crear/editar perfil: el caller solo puede tocar usuarios de las sedes que ve.
CREATE OR REPLACE FUNCTION public.admin_upsert_user_profile(p_user_id uuid, p_email text, p_nombre text, p_rol text, p_programa text DEFAULT NULL::text, p_sede_id text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_restringe        BOOLEAN;
  v_ve_todas_sedes   BOOLEAN;
  v_rol_actual       TEXT;
  v_sede_actual      TEXT;
  v_sede_nueva       TEXT := NULLIF(btrim(COALESCE(p_sede_id, '')), '');
BEGIN
  IF NOT tiene_permiso(auth.uid(), 'puedeGestionarUsuarios') THEN
    RAISE EXCEPTION 'No tienes permiso para gestionar usuarios.';
  END IF;

  SELECT rol, sede_id INTO v_rol_actual, v_sede_actual FROM user_profiles WHERE id = p_user_id;
  IF FOUND AND NOT usuario_puede_ver_sede(v_sede_actual) THEN
    RAISE EXCEPTION 'No tienes permiso para gestionar usuarios de esa sede.';
  END IF;
  IF NOT usuario_puede_ver_sede(v_sede_nueva) THEN
    RAISE EXCEPTION 'No tienes permiso para asignar usuarios a esa sede.';
  END IF;

  IF (p_rol = 'admin' OR v_rol_actual = 'admin')
     AND NOT admin_caller_es_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Solo una cuenta con rol admin puede asignar o modificar el rol admin.';
  END IF;

  SELECT restringe_programa, COALESCE((permisos->>'puedeVerTodasLasSedes')::boolean, false)
    INTO v_restringe, v_ve_todas_sedes
  FROM roles WHERE nombre = p_rol;

  IF v_restringe IS NULL THEN
    RAISE EXCEPTION 'El rol "%" no existe.', p_rol;
  END IF;
  IF v_restringe AND (p_programa IS NULL OR btrim(p_programa) = '') THEN
    RAISE EXCEPTION 'Este rol requiere un programa asignado.';
  END IF;

  IF NOT v_ve_todas_sedes AND v_sede_nueva IS NULL THEN
    RAISE EXCEPTION 'Este rol requiere una sede asignada.';
  END IF;
  IF p_sede_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM sedes WHERE id = p_sede_id) THEN
    RAISE EXCEPTION 'La sede "%" no existe.', p_sede_id;
  END IF;

  IF admin_quedaria_sin_gestion(p_user_id, p_rol, true) THEN
    RAISE EXCEPTION 'Este cambio dejaría el sistema sin ningún usuario activo con permiso para gestionar usuarios y roles.';
  END IF;

  INSERT INTO user_profiles (id, email, nombre, rol, programa, sede_id, creado_por)
  VALUES (
    p_user_id, p_email, p_nombre, p_rol, NULLIF(btrim(COALESCE(p_programa, '')), ''),
    v_sede_nueva,
    (SELECT nombre FROM user_profiles WHERE id = auth.uid())
  )
  ON CONFLICT (id) DO UPDATE
    SET email          = EXCLUDED.email,
        nombre         = EXCLUDED.nombre,
        rol            = EXCLUDED.rol,
        programa       = EXCLUDED.programa,
        sede_id        = EXCLUDED.sede_id,
        actualizado_en = now();
END;
$function$;

-- C3. Programas de un usuario: mismo alcance por sede y misma jerarquía admin.
CREATE OR REPLACE FUNCTION public.admin_set_user_programas(p_user_id uuid, p_programas text[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_rol        TEXT;
  v_sede       TEXT;
  v_restringe  BOOLEAN;
  v_limpios    TEXT[];
  v_principal  TEXT;
BEGIN
  IF NOT tiene_permiso(auth.uid(), 'puedeGestionarUsuarios') THEN
    RAISE EXCEPTION 'No tienes permiso para gestionar usuarios.';
  END IF;

  SELECT rol, sede_id INTO v_rol, v_sede FROM user_profiles WHERE id = p_user_id;
  IF v_rol IS NULL THEN
    RAISE EXCEPTION 'El usuario no existe.';
  END IF;

  IF NOT usuario_puede_ver_sede(v_sede) THEN
    RAISE EXCEPTION 'No tienes permiso para gestionar usuarios de esa sede.';
  END IF;
  IF v_rol = 'admin' AND NOT admin_caller_es_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Solo una cuenta con rol admin puede modificar a otra cuenta admin.';
  END IF;

  SELECT restringe_programa INTO v_restringe FROM roles WHERE nombre = v_rol;

  -- Limpia: quita blancos/duplicados. Si el rol NO restringe programa, se
  -- ignora lo que se haya mandado -- ese usuario ve todo, no tiene sentido
  -- guardarle una lista (mismo criterio que admin_upsert_user_profile ya
  -- aplica a la columna escalar: programa = NULL cuando no restringe).
  IF NOT v_restringe THEN
    v_limpios := ARRAY[]::TEXT[];
  ELSE
    SELECT array_agg(DISTINCT btrim(x)) INTO v_limpios
    FROM unnest(COALESCE(p_programas, ARRAY[]::TEXT[])) AS x
    WHERE btrim(x) <> '';

    IF v_limpios IS NULL OR array_length(v_limpios, 1) IS NULL THEN
      RAISE EXCEPTION 'Este rol requiere al menos un programa asignado.';
    END IF;
  END IF;

  DELETE FROM user_profiles_programas WHERE user_id = p_user_id;

  IF array_length(v_limpios, 1) IS NOT NULL THEN
    INSERT INTO user_profiles_programas (user_id, programa)
    SELECT p_user_id, p FROM unnest(v_limpios) AS p;
  END IF;

  -- Sincroniza la columna escalar "principal" -- ver contexto arriba.
  v_principal := v_limpios[1];
  UPDATE user_profiles
    SET programa = v_principal, actualizado_en = now()
    WHERE id = p_user_id;
END;
$function$;

-- ── D. buscar_docente_scan: solo personal registrado ───────────────────────────────────
-- Una cédula que no está vinculada ya no recibe el «último nombre usado» de asistencias previas
-- (lo escribe cada persona al escanear). La pantalla de escaneo pide el nombre cuando no hay resultado.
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

  RETURN json_build_object('encontrado', false);
END;
$function$;
