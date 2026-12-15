-- ============================================================================
-- 0110_cedula_normalizar_solo_digitos.sql
-- ============================================================================
-- Formato canónico de cédula = solo dígitos. Las funciones de marcaje
-- (horario_docente_hoy, registrar_asistencia, registrar_asistencia_manual)
-- comparan `cedula = p_cedula` de forma exacta, y el escaneo QR envía solo
-- dígitos. Un "V-12345678" guardado por cualquier otra vía (perfil del docente,
-- registro manual, SQL directo) no cruzaría nunca.
--
-- Nota de numeración: se aplicó en Supabase (15/12/2026) con el nombre
-- «0108_cedula_normalizar_solo_digitos», antes de que 0108 y 0109 se ocuparan en el repo
-- (rrhh_sugerencia_de_cedula, rrhh_personal_administrativo). El contenido es el mismo;
-- en el repo es la 0110. Supabase ordena por la marca de tiempo, no por este número.
--
-- Esta migración añade una segunda barrera, además de la normalización de la app
-- (src/utils/cedula.js): dos triggers BEFORE INSERT/UPDATE que dejan solo dígitos.
--   · docentes.cedula                 → solo dígitos; si no queda ninguno, NULL.
--   · asistencias_diarias.cedula_docente → solo dígitos; si no queda ninguno,
--                                         error (la columna es NOT NULL y un
--                                         valor vacío jamás cruzaría).
-- Como el trigger corre antes de los índices UNIQUE, "V-123" y "123" chocan en
-- UNIQUE(sede_id, cedula) en lugar de convivir como duplicados.
--
-- NO se tocan reportes_rrhh_celdas ni novedades_rrhh: pueden contener la clave
-- interna "SIN-CI-<id>" de docentes sin cédula (0106), que no es un número.
-- Límite conocido: el trigger normaliza lo que se GUARDA, no los parámetros que
-- las funciones usan para BUSCAR antes de insertar; la app debe seguir enviando
-- dígitos. Se puede ejecutar más de una vez.
-- ============================================================================

CREATE OR REPLACE FUNCTION public._docentes_normalizar_cedula()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
BEGIN
  IF NEW.cedula IS NOT NULL THEN
    NEW.cedula := NULLIF(regexp_replace(NEW.cedula, '[^0-9]', '', 'g'), '');
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public._asistencias_normalizar_cedula()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
BEGIN
  NEW.cedula_docente := regexp_replace(COALESCE(NEW.cedula_docente, ''), '[^0-9]', '', 'g');
  IF NEW.cedula_docente = '' THEN
    RAISE EXCEPTION 'cedula_docente invalida: debe contener dígitos'
      USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public._docentes_normalizar_cedula()      FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._asistencias_normalizar_cedula()   FROM PUBLIC, anon, authenticated;

-- INSERT siempre; UPDATE solo cuando la sentencia toca la columna de cédula.
DROP TRIGGER IF EXISTS trg_docentes_normalizar_cedula ON public.docentes;
CREATE TRIGGER trg_docentes_normalizar_cedula
  BEFORE INSERT OR UPDATE OF cedula ON public.docentes
  FOR EACH ROW EXECUTE FUNCTION public._docentes_normalizar_cedula();

DROP TRIGGER IF EXISTS trg_asistencias_normalizar_cedula ON public.asistencias_diarias;
CREATE TRIGGER trg_asistencias_normalizar_cedula
  BEFORE INSERT OR UPDATE OF cedula_docente ON public.asistencias_diarias
  FOR EACH ROW EXECUTE FUNCTION public._asistencias_normalizar_cedula();

-- Datos existentes: hoy ya están todos en formato canónico (0 filas afectadas).
-- Se deja por idempotencia; si alguna normalización chocara con otra fila por el
-- UNIQUE, la migración falla completa (transaccional) y no cambia nada.
UPDATE public.docentes
   SET cedula = NULLIF(regexp_replace(cedula, '[^0-9]', '', 'g'), '')
 WHERE cedula IS NOT NULL AND cedula ~ '[^0-9]';

UPDATE public.asistencias_diarias
   SET cedula_docente = regexp_replace(cedula_docente, '[^0-9]', '', 'g')
 WHERE cedula_docente ~ '[^0-9]'
   AND regexp_replace(cedula_docente, '[^0-9]', '', 'g') <> '';

-- Rollback: DROP TRIGGER trg_docentes_normalizar_cedula ON public.docentes;
--           DROP TRIGGER trg_asistencias_normalizar_cedula ON public.asistencias_diarias;
