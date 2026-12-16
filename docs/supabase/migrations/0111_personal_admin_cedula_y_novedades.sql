-- ============================================================================
-- 0111_personal_admin_cedula_y_novedades.sql
-- ============================================================================
-- Ajustes derivados de la revisión del trabajo de personal administrativo (0109):
--
-- 1) personal_admin.cedula → formato canónico SOLO DÍGITOS, igual que
--    docentes.cedula y asistencias_diarias.cedula_docente (0110). El escaneo QR
--    siempre envía solo dígitos; una cédula guardada como "E12345678" nunca
--    coincidía y esa persona quedaba con todo el mes en inasistencia
--    injustificada (código 05). La app ya normaliza al guardar (api.js); este
--    trigger lo refuerza para cualquier otra vía (SQL directo, importaciones).
--    Como corre antes del índice UNIQUE(sede_id, cedula), "V-123" y "123" chocan
--    en vez de convivir como duplicados.
--
-- 2) Política de lectura de personal_admin: se añade el permiso
--    puedeGestionarNovedadesRRHH. Quien registra novedades (reposos, vacaciones)
--    debe poder ver a quién se las asigna; sin esto, con solo ese permiso la lista
--    de personas llegaba vacía (RLS no da error, simplemente filtra).
--
-- 3) _rrhh_clave_cedula: search_path fijo (advertencia «function_search_path_mutable»
--    del linter de Supabase). Es una función pura; no cambia su resultado.
--
-- Estado de los datos al aplicar (15/12/2026): las 10 cédulas registradas ya estaban
-- en solo dígitos, así que el backfill no modifica filas (verificado con conteo + md5).
-- Se puede ejecutar más de una vez.
--
-- Rollback: DROP TRIGGER trg_personal_admin_normalizar_cedula ON public.personal_admin;
--           y volver a crear personal_admin_select con la definición de 0109.
-- ============================================================================

-- 1) Cédula del personal administrativo: solo dígitos -------------------------
CREATE OR REPLACE FUNCTION public._personal_admin_normalizar_cedula()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
BEGIN
  NEW.cedula := regexp_replace(COALESCE(NEW.cedula, ''), '[^0-9]', '', 'g');
  IF NEW.cedula = '' THEN
    RAISE EXCEPTION 'cedula invalida: debe contener dígitos'
      USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public._personal_admin_normalizar_cedula() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_personal_admin_normalizar_cedula ON public.personal_admin;
CREATE TRIGGER trg_personal_admin_normalizar_cedula
  BEFORE INSERT OR UPDATE OF cedula ON public.personal_admin
  FOR EACH ROW EXECUTE FUNCTION public._personal_admin_normalizar_cedula();

-- Datos existentes (hoy: 0 filas afectadas). Si una normalización chocara con otra
-- fila por el UNIQUE, la migración falla completa y no cambia nada.
UPDATE public.personal_admin
   SET cedula = regexp_replace(cedula, '[^0-9]', '', 'g')
 WHERE cedula ~ '[^0-9]'
   AND regexp_replace(cedula, '[^0-9]', '', 'g') <> '';

-- 2) Lectura de personal_admin también para quien gestiona novedades -----------
DROP POLICY IF EXISTS personal_admin_select ON public.personal_admin;
CREATE POLICY personal_admin_select ON public.personal_admin
  FOR SELECT TO authenticated
  USING (
    (   tiene_permiso(auth.uid(), 'puedeEditarDocentes')
     OR tiene_permiso(auth.uid(), 'puedeEditarHorarios')
     OR tiene_permiso(auth.uid(), 'puedeVerReporteRRHH')
     OR tiene_permiso(auth.uid(), 'puedeGestionarNovedadesRRHH'))
    AND _rrhh_sede_ok(sede_id)
  );

-- 3) search_path fijo en la clave de cédula ------------------------------------
ALTER FUNCTION public._rrhh_clave_cedula(text) SET search_path TO 'public';
