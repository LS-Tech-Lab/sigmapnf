-- 0118_validar_token_qr.sql
-- La pantalla pública de escaneo (DocenteScan) necesita saber, antes de mostrar los datos guardados en el
-- teléfono, si el QR sigue vigente. Lo hacía consultando la tabla qr_sessions con la clave anon, pero:
--   1) anon no puede leer esa tabla (la RLS solo concede lectura a authenticated, y desde 0117 ni
--      siquiera tiene privilegios), y
--   2) el filtro usaba la columna `activo`, que no existe (se llama `activa`).
-- Resultado: la consulta fallaba siempre y, con conexión, la pantalla de «confirmar con un toque» no
-- aparecía nunca (solo sin conexión). Esta RPC devuelve únicamente un booleano, sin abrir ninguna tabla.
--
-- No necesita límite de intentos: el token es un UUID aleatorio (122 bits), no se puede adivinar, y la
-- función no devuelve ningún dato de la sesión.
-- Rollback: DROP FUNCTION public.validar_token_qr(uuid);  (el frontend vuelve a caer al formulario).

CREATE OR REPLACE FUNCTION public.validar_token_qr(p_token uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM   qr_sessions
    WHERE  token = p_token
      AND  activa
      AND  now() <= expires_at
      AND  fecha = fecha_hoy_ve()
  );
$function$;

REVOKE ALL ON FUNCTION public.validar_token_qr(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.validar_token_qr(uuid) TO anon, authenticated, service_role;
