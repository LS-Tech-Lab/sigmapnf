-- ============================================================================
-- 0107_rrhh_mes_sin_datos.sql
-- ============================================================================
-- RRHH-1c: un mes sin ningún registro QR y sin ningún código en los días hábiles
-- (ni novedad ni corrección manual) ya no pasa a LISTO: queda EN_REVISION y por
-- lo tanto no puede autorizarse. Misma regla que mesSinDatos() en
-- src/utils/rrhh/resolverCodigos.js. Requiere 0106. Se puede ejecutar más de una vez.
-- ============================================================================

CREATE OR REPLACE FUNCTION public._rrhh_recalcular_estado(p_reporte UUID)
RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE v_pend INT; v_estado TEXT; v_av JSONB; v_dias JSONB; v_habiles INT; v_sin_datos BOOLEAN;
BEGIN
  SELECT estado, advertencias INTO v_estado, v_av FROM reportes_rrhh WHERE id = p_reporte;
  IF v_estado NOT IN ('BORRADOR','EN_REVISION','LISTO') THEN RETURN v_estado; END IF;
  SELECT count(*) INTO v_pend FROM reportes_rrhh_celdas
   WHERE reporte_id = p_reporte AND requiere_revision AND revisado_por IS NULL;

  v_dias    := COALESCE(v_av->'diasSinRegistros', '[]'::jsonb);
  v_habiles := COALESCE((v_av->>'totalDiasHabiles')::int, 0);
  v_sin_datos := v_habiles > 0 AND jsonb_array_length(v_dias) >= v_habiles
    AND NOT EXISTS (SELECT 1 FROM reportes_rrhh_celdas
                     WHERE reporte_id = p_reporte AND codigo IS NOT NULL AND v_dias ? fecha::text);

  v_estado := CASE WHEN v_pend = 0 AND NOT v_sin_datos THEN 'LISTO' ELSE 'EN_REVISION' END;
  UPDATE reportes_rrhh SET estado = v_estado WHERE id = p_reporte;
  RETURN v_estado;
END;
$$;
REVOKE ALL ON FUNCTION public._rrhh_recalcular_estado(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._rrhh_recalcular_estado(UUID) TO service_role;

-- Corrige los reportes sin autorizar que ya quedaron como LISTO (p. ej. noviembre 2026).
SELECT public._rrhh_recalcular_estado(id) FROM public.reportes_rrhh WHERE estado = 'LISTO';
