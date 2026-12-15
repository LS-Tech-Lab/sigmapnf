import React, { lazy, Suspense } from "react";
import { useAppDataContext } from "../context/AppDataContext";
import { formatLapso } from "../utils/lapso";
import HorariosSidebar from "./HorariosSidebar";
import HorariosTopbar from "./HorariosTopbar";
import Toast from "../components/Toast";
import ConfirmModal from "../components/ConfirmModal";
import ModalCambiarPassword from "../components/ModalCambiarPassword";
// ARCH-30 (auditoría 2 de agosto): antes solo existía el ErrorBoundary
// global de main.jsx envolviendo <App/> — un crash de render en cualquier
// vista de este layout (resumen, horarios, secciones, docentes, materias,
// asistencias) escalaba hasta ahí, tumbando TODO el árbol de React
// incluidos el sidebar y el topbar, en vez de quedar contenido en el área
// de contenido. Mismo patrón ya usado en AsistenciasModulo.jsx y
// AdminModulo.jsx: boundary local envolviendo el <main>, no el layout
// completo — el sidebar/topbar siguen navegables aunque una vista crashee.
import ErrorBoundary from "../components/ErrorBoundary";
import useModuloTema from "../hooks/useModuloTema";
// Fix ARCH-10/UX-7 (auditoría 9 de julio): ResumenView se mantiene con import
// estático a propósito — es la vista por defecto (`useState("resumen")` en
// App.jsx), la que ve todo el mundo justo después de iniciar sesión.
// Volverla lazy no reduce el tiempo de carga real (el chunk se pediría casi
// al instante de todos modos) y sí añadiría un salto de red + un parpadeo de
// "Cargando…" a la pantalla que más se visita. Las demás vistas de este
// archivo sí se benefician de lazy porque de verdad hay usuarios que nunca
// las abren en una sesión (secciones, materias, asistencias, etc.).
import ResumenView from "../components/ResumenView";

const UploadPreviewModal = lazy(() => import("../components/UploadPreviewModal"));
const HorariosView       = lazy(() => import("../components/HorariosView"));
const SeccionesView      = lazy(() => import("../components/SeccionesView"));
const DocentesView       = lazy(() => import("../components/DocentesView"));
const MateriasView       = lazy(() => import("../components/MateriasView"));
const AsistenciasView    = lazy(() => import("../components/AsistenciasView"));

// ADMIN-3 (auditoría 10 de julio): HistorialView, UsuariosView y LogsView
// se movieron a src/app/AdminModulo.jsx — ya no se renderizan desde aquí.

const LazyFallback = ({ label }) => (
  <div className="lazy-fallback">
    <i className="ti ti-loader-2 lazy-spin" aria-hidden="true" />
    {label}
  </div>
);

/**
 * Shell completo del módulo de Horarios.
 * Se monta cuando moduloActivo === "horarios" (o por defecto).
 *
 * El sidebar (marca, trimestre, selector de programa, navegación, admin y
 * lógica de expansión/colapso) vive en `HorariosSidebar.jsx`, y el header
 * (búsqueda global, menú de usuario, indicadores de sync) en
 * `HorariosTopbar.jsx` — extraídos de este archivo en ARCH-11. Este archivo
 * orquesta modales globales, el banner de modo consulta y el switch de
 * vistas del contenido principal.
 *
 * Props — estado de navegación:
 *   view, setView
 *   docenteNav, setDocenteNav
 *   materiaNav, setMateriaNav
 *   horariosTab, setHorariosTab
 *   lapso
 *   modoConsulta
 *   handleVolverActivo
 *
 * Props — sidebar UI:
 *   hovered, setHovered
 *   pinned, togglePin
 *   mobileOpen, setMobileOpen
 *   adminOpen, setAdminOpen
 *   userMenuOpen, setUserMenuOpen
 *   cambiarPwdOpen, setCambiarPwdOpen
 *   fileRef, backupRef
 *
 * Props — datos y auth:
 *   appData           — consumido desde AppDataContext (ARCH-8), ya no es prop
 *   horariosFilters   — resultado de useHorariosFilters
 *   permisos
 *   profile
 *   handleLogout
 *
 * Props — módulos:
 *   tieneHorarios, tieneQR
 *   onCambiarModulo   — setModuloActivo(null)
 */
export default function HorariosLayout({
  // Navegación
  view, setView,
  docenteNav, setDocenteNav,
  materiaNav, setMateriaNav,
  horariosTab, setHorariosTab,
  lapso,
  modoConsulta,
  handleVolverActivo,
  // Sidebar UI
  hovered, setHovered,
  pinned, togglePin,
  mobileOpen, setMobileOpen,
  adminOpen, setAdminOpen,
  userMenuOpen, setUserMenuOpen,
  cambiarPwdOpen, setCambiarPwdOpen,
  fileRef, backupRef,
  // Datos y auth (appData viene de AppDataContext — ARCH-8)
  horariosFilters,
  permisos,
  profile,
  handleLogout,
  // Módulos
  tieneHorarios,
  tieneQR,
  onCambiarModulo,
  // UX-4: badge de registros offline pendientes
  pendientesCount = 0,
}) {
  useModuloTema("horarios");
  const appData = useAppDataContext();

  const handleGoToConflictos = () => {
    setHorariosTab("conflictos");
    setView("horarios");
  };

  return (
    <div className="hl-root">

      {cambiarPwdOpen && (
        <ModalCambiarPassword
          onCerrar={() => setCambiarPwdOpen(false)}
          showToast={appData.showToast}
        />
      )}

      {/* Fix ARCH-10/UX-7: fallback=null a propósito — el componente ya
          retorna null cuando `open` es false, así que mientras carga su
          chunk no debe verse ningún spinner donde normalmente no hay nada */}
      <Suspense fallback={null}>
        <UploadPreviewModal
          open={!!appData.previewData}
          data={appData.previewData}
          onConfirm={appData.confirmPreview}
          onCancel={appData.cancelPreview}
        />
      </Suspense>

      {appData.toast && (
        <Toast message={appData.toast.message} type={appData.toast.type} onClose={appData.hideToast} />
      )}
      <ConfirmModal
        open={!!appData.confirmModal}
        title={appData.confirmModal?.title}
        message={appData.confirmModal?.message}
        confirmLabel={appData.confirmModal?.confirmLabel}
        danger={appData.confirmModal?.danger}
        onConfirm={appData.confirmModal?.onConfirm}
        onCancel={appData.closeConfirm}
      />

      {/* ── SIDEBAR ────────────────────────────────────────────────────────── */}
      <HorariosSidebar
        view={view} setView={setView}
        modoConsulta={modoConsulta}
        lapso={lapso}
        handleVolverActivo={handleVolverActivo}
        hovered={hovered} setHovered={setHovered}
        pinned={pinned} togglePin={togglePin}
        mobileOpen={mobileOpen} setMobileOpen={setMobileOpen}
        adminOpen={adminOpen} setAdminOpen={setAdminOpen}
        permisos={permisos}
        fileRef={fileRef} backupRef={backupRef}
      />

      {/* ── CONTENIDO PRINCIPAL ──────────────────────────────────────────────── */}
      <div className="hl-content-col">

        {/* Topbar */}
        <HorariosTopbar
          setView={setView} setDocenteNav={setDocenteNav} setMateriaNav={setMateriaNav}
          mobileOpen={mobileOpen} setMobileOpen={setMobileOpen}
          userMenuOpen={userMenuOpen} setUserMenuOpen={setUserMenuOpen}
          profile={profile}
          handleLogout={handleLogout}
          setCambiarPwdOpen={setCambiarPwdOpen}
          tieneHorarios={tieneHorarios}
          tieneQR={tieneQR}
          onCambiarModulo={onCambiarModulo}
          pendientesCount={pendientesCount}
        />

        {/* Banner modo consulta */}
        {modoConsulta && (
          <div className="hl-consulta-banner">
            <span className="hl-consulta-text">
              <i className="ti ti-archive" aria-hidden="true" /> Modo consulta — estás viendo el trimestre {formatLapso(lapso)} (solo lectura)
            </span>
            <button
              onClick={handleVolverActivo}
              className="hl-consulta-btn"
            >
              <i className="ti ti-arrow-back-up" aria-hidden="true" /> Volver al trimestre activo
            </button>
          </div>
        )}

        {/* Vistas */}
        <main className="hl-main">
          {/* ARCH-30: boundary local — un crash en cualquiera de las vistas
              de abajo se contiene acá, sidebar y topbar siguen operativos */}
          <ErrorBoundary>
          {view === "resumen" && (
            <ResumenView
              stats={appData.stats} data={appData.data}
              byDocente={appData.byDocente} byMateria={appData.byMateria}
              conflicts={appData.conflicts}
              getDocName={appData.getDocName} getMateriaName={appData.getMateriaName}
              onGoToConflictos={handleGoToConflictos}
              onGoToHorarios={() => setView("horarios")}
              isSyncing={appData.isSyncing}
              permisos={permisos}
            />
          )}
          {view === "horarios" && (
            <Suspense fallback={<LazyFallback label="Cargando horarios…" />}>
              <HorariosView
                filtered={appData.data.filter(d =>
                  (horariosFilters.selectedTrayecto === "all" || d.trayecto === horariosFilters.selectedTrayecto) &&
                  (horariosFilters.selectedSeccion  === "all" || d.sheet.trim() === horariosFilters.selectedSeccion) &&
                  (horariosFilters.activeDay        === "all" || d.dia === horariosFilters.activeDay)
                )}
                selectedTrayecto={horariosFilters.selectedTrayecto}
                setSelectedTrayecto={horariosFilters.setSelectedTrayecto}
                selectedSeccion={horariosFilters.selectedSeccion}
                setSelectedSeccion={horariosFilters.setSelectedSeccion}
                activeDay={horariosFilters.activeDay}
                setActiveDay={horariosFilters.setActiveDay}
                seccionesByTrayecto={horariosFilters.seccionesByTrayecto}
                expandedCell={horariosFilters.expandedCell}
                setExpandedCell={horariosFilters.setExpandedCell}
                getDocName={appData.getDocName}
                getMateriaName={appData.getMateriaName}
                allTrayectos={appData.allTrayectos}
                conflicts={appData.conflicts}
                onGoDocente={(d) => { setDocenteNav(d); setView("docentes"); }}
                initialTab={horariosTab}
                onConsumeInitialTab={() => setHorariosTab(null)}
                modoConsulta={modoConsulta}
                lapso={lapso}
                puedeEditar={permisos.puedeEditarHorarios}
                puedeBorrar={permisos.puedeBorrarHorarios}
                puedeCrearDocentes={permisos.puedeEditarDocentes || permisos.puedeImportarExcel}
                puedeCrearMaterias={permisos.puedeEditarMaterias || permisos.puedeImportarExcel}
                onSaveClase={permisos.puedeEditarHorarios ? appData.saveClase : null}
                onDeleteClase={permisos.puedeBorrarHorarios ? appData.deleteClase : null}
                // UX-66: agregar/duplicar clase. Además del permiso, se oculta en modo
                // consulta (trimestre cerrado): RLS (0099) lo rechazaría igual, pero así
                // el usuario no ve un botón que siempre falla.
                onCreateClase={permisos.puedeEditarHorarios && !modoConsulta ? appData.createClase : null}
                openConfirm={appData.openConfirm}
                closeConfirm={appData.closeConfirm}
              />
            </Suspense>
          )}
          {view === "secciones" && (
            <Suspense fallback={<LazyFallback label="Cargando secciones…" />}>
              <SeccionesView
                data={appData.data}
                getDocName={appData.getDocName}
                getMateriaName={appData.getMateriaName}
              />
            </Suspense>
          )}
          {view === "docentes" && (
            <Suspense fallback={<LazyFallback label="Cargando docentes…" />}>
              <DocentesView
                byDocente={appData.byDocente} conflicts={appData.conflicts}
                initialSel={docenteNav} onConsumeNav={() => setDocenteNav(null)}
                getDocName={appData.getDocName}
                onSaveDocenteName={permisos.puedeEditarDocentes ? appData.saveDocenteName : null}
                getDocCedula={appData.getDocCedula}
                getDocCedulaFuente={appData.getDocCedulaFuente}
                onSaveDocenteCedula={permisos.puedeEditarDocentes ? appData.saveDocenteCedula : null}
                getDocPerfil={appData.getDocPerfil}
                onSaveDocentePerfil={permisos.puedeEditarDocentes ? appData.saveDocentePerfil : null}
                modoConsulta={modoConsulta}
                lapso={lapso}
              />
            </Suspense>
          )}
          {view === "materias" && (
            <Suspense fallback={<LazyFallback label="Cargando materias…" />}>
              <MateriasView
                byMateria={appData.byMateria} initialSel={materiaNav}
                onConsumeNav={() => setMateriaNav(null)}
                getMateriaName={appData.getMateriaName}
                onSaveMateriaName={permisos.puedeEditarMaterias ? appData.saveMateriaName : null}
                data={appData.data} getDocName={appData.getDocName}
                modoConsulta={modoConsulta}
                lapso={lapso}
              />
            </Suspense>
          )}
          {view === "asistencias" && (
            <Suspense fallback={<LazyFallback label="Cargando asistencias…" />}>
              <AsistenciasView
                data={appData.data} getDocName={appData.getDocName}
                getMateriaName={appData.getMateriaName} lapso={lapso}
              />
            </Suspense>
          )}
          </ErrorBoundary>
        </main>
      </div>
    </div>
  );
}
