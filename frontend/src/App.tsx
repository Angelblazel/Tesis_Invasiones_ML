import { useCallback, useEffect, useMemo, useState } from "react";
import { AuditoriaMLView } from "./components/AuditoriaMLView";
import { ControlRail } from "./components/ControlRail";
import { MapView } from "./components/MapView";
import { PredioDrawer } from "./components/PredioDrawer";
import { PriorizacionTable } from "./components/PriorizacionTable";
import { TopBar } from "./components/TopBar";
import {
  exportarRutaFiscalizacion,
  fetchCapaContextual,
  fetchDetallePredio,
  fetchPredios,
  fetchResumenSSTD,
} from "./services/api";
import type {
  CapaNombre,
  CapasVisibles,
  DetallePredioResponse,
  FiltrosState,
  GenericFeatureCollection,
  PrediosResponse,
  ResumenSSTD,
  ThemeMode,
  VistaActiva,
} from "./types/sstd";

const FILTROS_INICIALES: FiltrosState = {
  min_prob: 0.7,
  max_prob: 1.0,
  min_pendiente: 0,
  max_pendiente: null,
  min_dist_agua: null,
  max_dist_agua: null,
  max_dist_calle: null,
  min_dist_comisaria: null,
  max_dist_comisaria: null,
  min_pob: null,
  max_pob: null,
  sector: null,
  q: "",
};

const CAPAS_NOMBRES: CapaNombre[] = ["cenepred", "comisarias", "colegios", "sectores"];

function getInitialTheme(): ThemeMode {
  try {
    const saved = window.localStorage.getItem("sstd-theme");
    if (saved === "dark" || saved === "light") return saved;
  } catch {
    // Sin acceso a localStorage
  }
  return "light";
}

export function App() {
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);
  const [vistaActiva, setVistaActiva] = useState<VistaActiva>("visor");
  const [filtros, setFiltros] = useState<FiltrosState>(FILTROS_INICIALES);
  const [searchInput, setSearchInput] = useState<string>("");

  const [resumen, setResumen] = useState<ResumenSSTD | null>(null);
  const [resumenLoading, setResumenLoading] = useState<boolean>(true);
  const [apiEstado, setApiEstado] = useState<"loading" | "ok" | "error">("loading");

  const [prediosData, setPrediosData] = useState<PrediosResponse | null>(null);
  const [prediosLoading, setPrediosLoading] = useState<boolean>(true);
  const [prediosError, setPrediosError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState<number>(0);

  const [capasVisibles, setCapasVisibles] = useState<CapasVisibles>({
    cenepred: true,
    comisarias: false,
    colegios: false,
    sectores: true,
  });
  const [capasData, setCapasData] = useState<
    Partial<Record<CapaNombre, GenericFeatureCollection>>
  >({});

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detalle, setDetalle] = useState<DetallePredioResponse | null>(null);
  const [detalleLoading, setDetalleLoading] = useState<boolean>(false);
  const [detalleError, setDetalleError] = useState<string | null>(null);
  const [detalleNonce, setDetalleNonce] = useState<number>(0);

  const [flyToTarget, setFlyToTarget] = useState<{
    lng: number;
    lat: number;
    zoom?: number;
    ts: number;
  } | null>(null);

  const [rutaIds, setRutaIds] = useState<Set<string>>(() => new Set());
  const [exportando, setExportando] = useState<boolean>(false);
  const [exportMessage, setExportMessage] = useState<{
    tipo: "ok" | "error";
    texto: string;
  } | null>(null);

  // Sincronizar tema con atributo DOM y localStorage
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      window.localStorage.setItem("sstd-theme", theme);
    } catch {
      // Sin acceso a localStorage
    }
  }, [theme]);

  // Debounce del buscador hacia filtros.q
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setFiltros((prev) =>
        prev.q === searchInput ? prev : { ...prev, q: searchInput },
      );
    }, 220);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  // Cargar resumen global y métricas del modelo
  useEffect(() => {
    const controller = new AbortController();
    setResumenLoading(true);
    setApiEstado("loading");
    fetchResumenSSTD(controller.signal)
      .then((data) => {
        setResumen(data);
        setApiEstado("ok");
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        console.error(err);
        setApiEstado("error");
      })
      .finally(() => {
        if (!controller.signal.aborted) setResumenLoading(false);
      });
    return () => controller.abort();
  }, [reloadNonce]);

  // Cargar capas contextuales visibles bajo demanda
  useEffect(() => {
    const pendientes = CAPAS_NOMBRES.filter(
      (c) => capasVisibles[c] && !capasData[c],
    );
    if (pendientes.length === 0) return;
    const controller = new AbortController();

    pendientes.forEach((capa) => {
      fetchCapaContextual(capa, controller.signal)
        .then((fc) => {
          setCapasData((prev) => ({ ...prev, [capa]: fc }));
        })
        .catch((err: unknown) => {
          if (!controller.signal.aborted) console.error(err);
        });
    });

    return () => controller.abort();
  }, [capasVisibles, capasData]);

  // Consultar predios filtrados
  useEffect(() => {
    const controller = new AbortController();
    setPrediosLoading(true);
    setPrediosError(null);

    fetchPredios(filtros, controller.signal)
      .then((res) => {
        setPrediosData(res);
        setApiEstado("ok");
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setPrediosError(
          err instanceof Error ? err.message : "Error al consultar predios.",
        );
        setApiEstado("error");
      })
      .finally(() => {
        if (!controller.signal.aborted) setPrediosLoading(false);
      });

    return () => controller.abort();
  }, [filtros, reloadNonce]);

  // Consultar ficha técnica y explicabilidad local al seleccionar predio
  useEffect(() => {
    if (!selectedId) {
      setDetalle(null);
      setDetalleError(null);
      return;
    }
    const controller = new AbortController();
    setDetalleLoading(true);
    setDetalleError(null);

    fetchDetallePredio(selectedId, controller.signal)
      .then((res) => setDetalle(res))
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setDetalleError(
          err instanceof Error ? err.message : "No se pudo cargar la ficha XAI.",
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) setDetalleLoading(false);
      });

    return () => controller.abort();
  }, [selectedId, detalleNonce]);

  const updateFiltros = useCallback((patch: Partial<FiltrosState>) => {
    setFiltros((prev) => ({ ...prev, ...patch }));
  }, []);

  const resetFiltros = useCallback(() => {
    setSearchInput("");
    setFiltros(FILTROS_INICIALES);
  }, []);

  const hayFiltrosActivos = useMemo(
    () =>
      Math.abs(filtros.min_prob - 0.7) > 0.001 ||
      Math.abs(filtros.max_prob - 1.0) > 0.001 ||
      filtros.min_pendiente !== 0 ||
      filtros.max_pendiente !== null ||
      filtros.min_dist_agua !== null ||
      filtros.max_dist_agua !== null ||
      filtros.max_dist_calle !== null ||
      filtros.min_dist_comisaria !== null ||
      filtros.max_dist_comisaria !== null ||
      filtros.min_pob !== null ||
      filtros.max_pob !== null ||
      filtros.sector !== null ||
      filtros.q.trim() !== "",
    [filtros],
  );

  const toggleCapa = useCallback((capa: keyof CapasVisibles) => {
    setCapasVisibles((prev) => ({ ...prev, [capa]: !prev[capa] }));
  }, []);

  const toggleRuta = useCallback((id: string) => {
    setRutaIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const toggleMultipleRuta = useCallback((ids: string[], add: boolean) => {
    setRutaIds((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        if (add) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  }, []);

  const ejecutarExportacion = useCallback(
    async ({
      formato,
      cuadrilla,
      maxItems,
      overrideIds,
    }: {
      formato: "csv" | "pdf";
      cuadrilla: string;
      maxItems: number;
      overrideIds?: string[];
    }) => {
      setExportando(true);
      setExportMessage(null);
      try {
        const idsToUse =
          overrideIds ?? (rutaIds.size > 0 ? Array.from(rutaIds) : undefined);

        const filename = await exportarRutaFiscalizacion({
          predio_ids: idsToUse,
          filtros: idsToUse
            ? undefined
            : {
                min_prob: filtros.min_prob,
                max_prob: filtros.max_prob,
                min_pendiente: filtros.min_pendiente,
                max_pendiente: filtros.max_pendiente,
                min_dist_agua: filtros.min_dist_agua,
                max_dist_agua: filtros.max_dist_agua,
                max_dist_calle: filtros.max_dist_calle,
                min_dist_comisaria: filtros.min_dist_comisaria,
                max_dist_comisaria: filtros.max_dist_comisaria,
                min_pob: filtros.min_pob,
                max_pob: filtros.max_pob,
                sector: filtros.sector,
                q: filtros.q.trim() || null,
              },
          max_items: maxItems,
          formato,
          cuadrilla: cuadrilla.trim() || "Cuadrilla Municipal SJL-01",
        });

        setExportMessage({
          tipo: "ok",
          texto: `Hoja de ruta descargada correctamente: ${filename}`,
        });
      } catch (err: unknown) {
        setExportMessage({
          tipo: "error",
          texto:
            err instanceof Error
              ? err.message
              : "No se pudo descargar la hoja de ruta.",
        });
      } finally {
        setExportando(false);
      }
    },
    [filtros, rutaIds],
  );

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden bg-[var(--bg-canvas)]">
      <TopBar
        vistaActiva={vistaActiva}
        onChangeVista={setVistaActiva}
        totalUniverso={resumen?.metadatos.total_predios ?? 71704}
        totalFiltrados={prediosData?.total_filtrados ?? 0}
        criticosGlobalesP70={resumen?.metadatos.predios_criticos_p70 ?? 0}
        seleccionadosCount={rutaIds.size}
        modeloGanador={resumen?.metadatos.modelo_ganador ?? "Modelo SSTD"}
        f1Ganador={resumen?.metricas_ganador_test_070["F1-Score"] ?? 0}
        aucGanador={resumen?.metricas_ganador_test_070["ROC-AUC"] ?? 0}
        apiEstado={apiEstado}
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === "light" ? "dark" : "light"))}
        exportando={exportando}
        onExportarRapido={() =>
          ejecutarExportacion({
            formato: "pdf",
            cuadrilla: "Cuadrilla Municipal SJL-01 (Zona Norte - Canto Grande)",
            maxItems: 100,
          })
        }
      />

      <main className="flex-1 flex flex-col lg:flex-row min-h-0 relative overflow-hidden">
        {vistaActiva !== "auditoria" && (
          <ControlRail
            filtros={filtros}
            searchInput={searchInput}
            onSearchChange={setSearchInput}
            onUpdateFiltros={updateFiltros}
            onResetFiltros={resetFiltros}
            onSelectPredio={(id) => setSelectedId(id)}
            onFlyTo={(lng, lat, zoom) =>
              setFlyToTarget({ lng, lat, zoom, ts: Date.now() })
            }
            capas={capasVisibles}
            onToggleCapa={toggleCapa}
            barridoGanador={resumen?.barrido_umbrales.barrido_ganador ?? []}
            totalFiltrados={prediosData?.total_filtrados ?? 0}
            hayFiltrosActivos={hayFiltrosActivos}
          />
        )}

        {vistaActiva === "visor" && (
          <MapView
            theme={theme}
            prediosData={prediosData}
            loading={prediosLoading}
            error={prediosError}
            onRetry={() => setReloadNonce((n) => n + 1)}
            onResetFiltros={resetFiltros}
            selectedId={selectedId}
            onSelectPredio={(id) => setSelectedId(id)}
            capasVisibles={capasVisibles}
            capasData={capasData}
            flyToTarget={flyToTarget}
          />
        )}

        {vistaActiva === "priorizacion" && (
          <PriorizacionTable
            features={prediosData?.features ?? []}
            totalFiltrados={prediosData?.total_filtrados ?? 0}
            loading={prediosLoading}
            filtros={filtros}
            onUpdateFiltros={updateFiltros}
            onResetFiltros={resetFiltros}
            selectedId={selectedId}
            rutaIds={rutaIds}
            onToggleRuta={toggleRuta}
            onToggleMultipleRuta={toggleMultipleRuta}
            onClearRuta={() => setRutaIds(new Set())}
            onInspectPredio={(id) => setSelectedId(id)}
            onLocatePredio={(id, lng, lat) => {
              setSelectedId(id);
              setVistaActiva("visor");
              setFlyToTarget({ lng, lat, zoom: 16.2, ts: Date.now() });
            }}
            onExportarRuta={ejecutarExportacion}
            exportando={exportando}
            exportMessage={exportMessage}
          />
        )}

        {vistaActiva === "auditoria" && (
          <AuditoriaMLView resumen={resumen} loading={resumenLoading} />
        )}

        <PredioDrawer
          open={selectedId !== null}
          loading={detalleLoading}
          error={detalleError}
          detalle={detalle}
          estaEnRuta={selectedId !== null && rutaIds.has(selectedId)}
          onClose={() => setSelectedId(null)}
          onRetry={() => setDetalleNonce((n) => n + 1)}
          onToggleRuta={toggleRuta}
          onCentrarMapa={(lng, lat) => {
            setVistaActiva("visor");
            setFlyToTarget({ lng, lat, zoom: 16.2, ts: Date.now() });
          }}
          onDescargarFichaPdf={(id) =>
            ejecutarExportacion({
              formato: "pdf",
              cuadrilla: "Inspección Puntual SJL",
              maxItems: 1,
              overrideIds: [id],
            })
          }
        />
      </main>
    </div>
  );
}

export default App;
