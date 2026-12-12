import { useSyncExternalStore, useCallback } from "react";
import { obtenerPreferencia, obtenerTema, suscribirTema, establecerPreferencia } from "../utils/tema";

/** { preferencia: "claro"|"oscuro"|"auto", tema: "light"|"dark", cambiar(pref) } */
export default function useTema() {
  const preferencia = useSyncExternalStore(suscribirTema, obtenerPreferencia, () => "claro");
  const tema = useSyncExternalStore(suscribirTema, obtenerTema, () => "light");
  const cambiar = useCallback((p) => establecerPreferencia(p), []);
  return { preferencia, tema, cambiar };
}
