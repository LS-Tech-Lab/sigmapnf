-- ============================================================================
-- 0113_rrhh_escaneo_personal_administrativo.sql
-- ============================================================================
-- RRHH-3: dejar el escaneo QR listo para el PERSONAL ADMINISTRATIVO que no es docente.
--
-- Hallazgo (revisión previa a la activación del QR): ni buscar_docente_scan ni el aviso
-- «cédulas sin vincular» conocían a personal_admin. Consecuencias para quien es solo
-- administrativo:
--   1. Al escanear por primera vez el sistema no lo encontraba y le pedía teclear su nombre
--      (autodeclarado, con riesgo de escribirlo distinto cada vez).
--   2. El aviso «sin vincular» lo trataba como un docente sin ficha en el horario (falsa alarma).
--
-- Cambios:
--   · buscar_docente_scan: tras el catálogo de docentes, busca en personal_admin ACTIVO de la
--     misma sede y devuelve su nombre registrado. Misma firma, mismos permisos (anon puede
--     ejecutarla: es la pantalla pública de escaneo, igual que antes). El cliente solo usa
--     `encontrado` y `nombre`; `fuente` es informativa.
--   · cedulas_sin_vincular(p_sede, p_cedulas): de una lista de cédulas devuelve las que no son
--     ni de un docente ni de personal administrativo de esa sede (compara con la misma
--     normalización que el resto del módulo). Solo authenticated; devuelve un subconjunto de lo
--     que se le pasa, así que no revela nada nuevo.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.buscar_docente_scan(p_token uuid, p_cedula text)
RETURNS json
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_sede_id     TEXT;
  v_nombre      TEXT;
BEGIN
  SELECT sede_id INTO v_sede_id FROM qr_sessions WHERE token = p_token LIMIT 1;

  IF v_sede_id IS NULL THEN
    RETURN json_build_object('encontrado', false);
  END IF;

  -- Fuente 1: catálogo de docentes (nombre canónico, misma sede)
  SELECT nombre_raw INTO v_nombre
  FROM   docentes
  WHERE  cedula = p_cedula AND sede_id = v_sede_id
  LIMIT  1;

  IF v_nombre IS NOT NULL THEN
    RETURN json_build_object('encontrado', true, 'nombre', v_nombre, 'fuente', 'docentes');
  END IF;

  -- Fuente 1b (RRHH-3): personal administrativo activo de la misma sede (nombre registrado)
  SELECT nombre INTO v_nombre
  FROM   personal_admin
  WHERE  cedula = p_cedula AND sede_id = v_sede_id AND activo
  LIMIT  1;

  IF v_nombre IS NOT NULL THEN
    RETURN json_build_object('encontrado', true, 'nombre', v_nombre, 'fuente', 'personal_admin');
  END IF;

  -- Fuente 2: última asistencia registrada por esa cédula en esa sede
  SELECT nombre_docente INTO v_nombre
  FROM   asistencias_diarias
  WHERE  cedula_docente = p_cedula
    AND  sede_id        = v_sede_id
    AND  nombre_docente IS NOT NULL
  ORDER  BY fecha DESC, hora_registro DESC
  LIMIT  1;

  IF v_nombre IS NOT NULL THEN
    RETURN json_build_object('encontrado', true, 'nombre', v_nombre, 'fuente', 'asistencias_diarias');
  END IF;

  RETURN json_build_object('encontrado', false);
END;
$$;
-- CREATE OR REPLACE conserva los permisos; se reafirman por claridad (la pantalla de escaneo es pública).
REVOKE ALL ON FUNCTION public.buscar_docente_scan(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.buscar_docente_scan(uuid, text) TO anon, authenticated, service_role;


CREATE OR REPLACE FUNCTION public.cedulas_sin_vincular(p_sede TEXT, p_cedulas TEXT[])
RETURNS TEXT[]
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_sede IS NULL OR NOT _rrhh_sede_ok(p_sede) THEN
    RETURN ARRAY[]::text[];       -- sin acceso a la sede: no se avisa de nada
  END IF;
  RETURN COALESCE((
    SELECT array_agg(c) FROM unnest(p_cedulas) AS c
    WHERE NOT EXISTS (SELECT 1 FROM docentes d
                       WHERE d.sede_id = p_sede AND _rrhh_clave_cedula(d.cedula) = _rrhh_clave_cedula(c))
      AND NOT EXISTS (SELECT 1 FROM personal_admin pa
                       WHERE pa.sede_id = p_sede AND _rrhh_clave_cedula(pa.cedula) = _rrhh_clave_cedula(c))
  ), ARRAY[]::text[]);
END;
$$;
REVOKE ALL ON FUNCTION public.cedulas_sin_vincular(TEXT, TEXT[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cedulas_sin_vincular(TEXT, TEXT[]) TO authenticated;
