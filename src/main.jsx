import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import ErrorBoundary from './components/ErrorBoundary'
import { logger } from './utils/logger'
import { iniciarTema } from './utils/tema'
import './index.css'

// ADMIN-7: identidad de instalación por ruta. vite-plugin-pwa inyecta un
// único <link rel="manifest"> apuntando al manifest de la app completa
// ("SIGMA PNF", start_url "/") — correcto para el caso general, pero
// incorrecto para /scan y la proyección QR: si un docente instala desde
// /scan con ESE manifest, el ícono en su celular abre "/" (pantalla de
// login), no "/scan". Acá se reemplaza ese link, antes de montar React,
// por uno de los manifests dedicados (public/manifest-scan.webmanifest,
// public/manifest-proyeccion.webmanifest) cuando corresponde — mismos
// iconos, pero start_url/scope/name propios. document.title y el meta
// apple-mobile-web-app-title (iOS ignora manifest.name) se ajustan igual,
// para que "Agregar a inicio" en Safari también use el nombre correcto.
function configurarIdentidadPWA() {
  const enScan = window.location.pathname === '/scan';
  const enProyeccion = new URLSearchParams(window.location.search).get('proyeccion') === '1';

  if (!enScan && !enProyeccion) return; // caso general: se deja el manifest de la app completa

  const href = enScan ? '/manifest-scan.webmanifest' : '/manifest-proyeccion.webmanifest';
  const titulo = enScan ? 'SIGMA Scan QR' : 'SIGMA Proyección';

  const linkExistente = document.querySelector('link[rel="manifest"]');
  if (linkExistente) {
    linkExistente.setAttribute('href', href);
  } else {
    const link = document.createElement('link');
    link.rel = 'manifest';
    link.href = href;
    document.head.appendChild(link);
  }

  document.title = titulo;
  document.querySelector('meta[name="apple-mobile-web-app-title"]')
    ?.setAttribute('content', titulo);
}
configurarIdentidadPWA();

// Fix OFF-5 / ARCH-10: registrar el Service Worker explícitamente para habilitar
// banners de actualización y garantizar el ciclo de vida del SW en
// todos los entornos (incluido tras recargas forzadas).
//
// ARCH-10: antes usábamos registerType 'autoUpdate', que recarga la página
// SOLA en cuanto detecta una versión nueva — sin avisar, sin importar si
// el usuario está a mitad de escribir su correo en el login. Con 'prompt'
// (ver vite.config.js) el SW nuevo se queda esperando y solo se activa
// cuando el usuario confirma. El banner de abajo es DOM plano, no React,
// a propósito: debe poder mostrarse en CUALQUIER pantalla (login incluido,
// donde el árbol de React todavía no monta el <Toast> de la app).
import { registerSW } from 'virtual:pwa-register'
import { registrarEventoDiagnostico } from './utils/diagnosticoColgadas'

// DIAG-1: reporte de que la app se cuelga sin patrón fijo y que F5 NO lo
// libera (solo cerrar la pestaña). Eso sobrevivir al F5 es la pista de
// que el Service Worker (NetworkFirst para el endpoint de Supabase)
// podría quedar esperando una petición de red que nunca responde. Este
// listener no arregla nada -- solo deja constancia de cuándo el
// controller del SW cambia, para poder correlacionarlo con reportes de
// colgado si coinciden en el tiempo.
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    registrarEventoDiagnostico('sw_controllerchange', {});
  });
}

function mostrarBannerActualizacion(updateSW) {
  if (document.getElementById('sw-update-banner')) return; // ya visible

  const banner = document.createElement('div');
  banner.id = 'sw-update-banner';
  banner.className = 'sw-update-banner';
  banner.setAttribute('role', 'status');
  banner.innerHTML = `
    <span>Hay una nueva versión disponible.</span>
    <button id="sw-update-btn" class="sw-update-banner-btn">Actualizar</button>
    <button id="sw-update-dismiss" class="sw-update-banner-dismiss" aria-label="Cerrar">×</button>
  `;
  document.body.appendChild(banner);

  document.getElementById('sw-update-btn').addEventListener('click', () => {
    updateSW(true);
  });
  document.getElementById('sw-update-dismiss').addEventListener('click', () => {
    banner.remove();
  });
}

const updateSW = registerSW({
  onNeedRefresh() {
    mostrarBannerActualizacion(updateSW);
  },
  onOfflineReady() {
    logger.info('[SIGMA PWA] App lista para funcionar sin conexión.');
  },
  onRegisterError(error) {
    logger.error('[SIGMA PWA] Error registrando el Service Worker:', error);
    registrarEventoDiagnostico('sw_register_error', { mensaje: String(error?.message || error) });
  },
})

// Mejora 6: ErrorBoundary en la raíz captura cualquier crash de render
// y muestra un mensaje amigable en lugar de pantalla blanca.
iniciarTema();

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>
)
