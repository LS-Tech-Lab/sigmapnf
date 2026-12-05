import { useEffect } from "react";

// Cada módulo tiene su propio color de acento (ver [data-modulo] en index.css):
// el color le dice a la persona en qué parte del sistema está. El atributo va en
// <html> (no en el contenedor del módulo) para que también lo hereden los
// modales y toasts que se montan fuera de él.
export const MODULOS_TEMA = ["horarios", "asistencias", "admin"];

export default function useModuloTema(modulo) {
  useEffect(() => {
    if (!MODULOS_TEMA.includes(modulo)) return undefined;
    const raiz = document.documentElement;
    raiz.dataset.modulo = modulo;
    return () => {
      if (raiz.dataset.modulo === modulo) delete raiz.dataset.modulo;
    };
  }, [modulo]);
}
