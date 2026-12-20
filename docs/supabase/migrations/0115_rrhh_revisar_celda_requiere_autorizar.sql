-- 0115_rrhh_revisar_celda_requiere_autorizar.sql
-- H-08: cambiar códigos de asistencia en un reporte RRHH exige puedeAutorizarReporteRRHH
-- (antes bastaba puedeVerReporteRRHH). Único cambio: el permiso comprobado.
-- Rollback: volver a 'puedeVerReporteRRHH' en la llamada a _rrhh_acceso_ok.

CREATE OR REPLACE FUNCTION public.rrhh_revisar_celda(p_reporte uuid, p_cedula text, p_fecha date, p_codigo text, p_nota text DEFAULT NULL::text)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_r reportes_rrhh; v_c reportes_rrhh_celdas; v_nombre TEXT; v_estado TEXT;
BEGIN
  SELECT * INTO v_r FROM reportes_rrhh WHERE id = p_reporte FOR UPDATE;
  IF NOT FOUND OR NOT _rrhh_acceso_ok(v_r.sede_id, v_r.programa, 'puedeAutorizarReporteRRHH') THEN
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
$function$;
