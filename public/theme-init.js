/* Aplica el tema guardado ANTES del primer pintado, para que no haya destello al recargar.
   Mismo criterio que src/utils/tema.js (resolverTema). Es un archivo aparte porque la política de
   seguridad (CSP) no permite scripts en línea. "Claro" es el valor por defecto. */
(function () {
  try {
    var pref = localStorage.getItem('sigma-tema');
    var oscuro = pref === 'oscuro' ||
      (pref === 'auto' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.setAttribute('data-theme', oscuro ? 'dark' : 'light');
    if (oscuro) {
      var meta = document.querySelector('meta[name="theme-color"]');
      if (meta) { meta.setAttribute('data-claro', meta.getAttribute('content') || ''); meta.setAttribute('content', '#0b1220'); }
    }
  } catch (e) { /* sin almacenamiento: se queda en claro */ }
})();
