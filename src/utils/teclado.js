/**
 * Props para que un elemento NO nativo (div, li…) con onClick sea operable con teclado y
 * lector de pantalla: rol de botón, foco (Tab), y activación con Enter o Espacio.
 *
 * Solo reacciona cuando la tecla se pulsa sobre el propio elemento: si dentro hay un botón o
 * un enlace real, sus teclas no se interceptan. El foco visible lo da la regla global de index.css.
 */
export function propsBoton(onActivar, extra = {}) {
  return {
    role: "button",
    tabIndex: 0,
    onClick: onActivar,
    onKeyDown: (e) => {
      if (e.target !== e.currentTarget) return;
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        onActivar(e);
      }
    },
    ...extra,
  };
}
