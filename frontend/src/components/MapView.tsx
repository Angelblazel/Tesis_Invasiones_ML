import { useCallback, useEffect, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import { AlertCircle, Compass, RefreshCw, RotateCcw } from "lucide-react";
import type {
  CapaNombre,
  CapasVisibles,
  GenericFeatureCollection,
  PredioProperties,
  PrediosResponse,
  ThemeMode,
} from "../types/sstd";

interface MapViewProps {
  theme: ThemeMode;
  prediosData: PrediosResponse | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onResetFiltros: () => void;
  selectedId: string | null;
  onSelectPredio: (id: string) => void;
  capasVisibles: CapasVisibles;
  capasData: Partial<Record<CapaNombre, GenericFeatureCollection>>;
  flyToTarget: { lng: number; lat: number; zoom?: number; ts: number } | null;
}

interface HoverTooltip {
  x: number;
  y: number;
  titulo: string;
  subtitulo: string;
  prob?: number;
  pendiente?: number;
  sector?: string;
}

const SJL_BOUNDS: [[number, number], [number, number]] = [
  [-77.03, -12.04],
  [-76.92, -11.92],
];

const CARTO_STYLES: Record<ThemeMode, string> = {
  light: "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json",
  dark: "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json",
};

const EMPTY_FC = { type: "FeatureCollection" as const, features: [] };

export function MapView({
  theme,
  prediosData,
  loading,
  error,
  onRetry,
  onResetFiltros,
  selectedId,
  onSelectPredio,
  capasVisibles,
  capasData,
  flyToTarget,
}: MapViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const loadedRef = useRef(false);
  const activeThemeRef = useRef<ThemeMode>(theme);

  const onSelectRef = useRef(onSelectPredio);
  onSelectRef.current = onSelectPredio;

  const prediosDataRef = useRef(prediosData);
  prediosDataRef.current = prediosData;

  const capasDataRef = useRef(capasData);
  capasDataRef.current = capasData;

  const capasVisiblesRef = useRef(capasVisibles);
  capasVisiblesRef.current = capasVisibles;

  const selectedIdRef = useRef(selectedId);
  selectedIdRef.current = selectedId;

  const [tooltip, setTooltip] = useState<HoverTooltip | null>(null);

  const syncCustomLayers = useCallback((map: maplibregl.Map) => {
    const isDark = activeThemeRef.current === "dark";
    const fcPredios = {
      type: "FeatureCollection" as const,
      features: (prediosDataRef.current?.features ?? []) as unknown as GeoJSON.Feature[],
    };

    if (!map.getSource("sectores-src")) {
      map.addSource("sectores-src", {
        type: "geojson",
        data: (capasDataRef.current.sectores as unknown as GeoJSON.FeatureCollection) ?? EMPTY_FC,
      });
      map.addSource("predios-src", { type: "geojson", data: fcPredios });
      map.addSource("colegios-src", {
        type: "geojson",
        data: (capasDataRef.current.colegios as unknown as GeoJSON.FeatureCollection) ?? EMPTY_FC,
      });
      map.addSource("comisarias-src", {
        type: "geojson",
        data: (capasDataRef.current.comisarias as unknown as GeoJSON.FeatureCollection) ?? EMPTY_FC,
      });
      map.addSource("cenepred-src", {
        type: "geojson",
        data: (capasDataRef.current.cenepred as unknown as GeoJSON.FeatureCollection) ?? EMPTY_FC,
      });

      map.addLayer({
        id: "sectores-fill",
        type: "fill",
        source: "sectores-src",
        paint: {
          "fill-color": isDark ? "#94a3b8" : "#475569",
          "fill-opacity": 0.06,
        },
      });
      map.addLayer({
        id: "sectores-line",
        type: "line",
        source: "sectores-src",
        paint: {
          "line-color": isDark ? "#94a3b8" : "#475569",
          "line-width": 1.4,
          "line-dasharray": [4, 3],
        },
      });

      map.addLayer({
        id: "predios-fill",
        type: "fill",
        source: "predios-src",
        paint: {
          "fill-color": [
            "step",
            ["get", "prob_riesgo"],
            "#d97706",
            0.7,
            "#dc2626",
            0.85,
            "#991b1b",
          ],
          "fill-opacity": 0.78,
        },
      });

      map.addLayer({
        id: "predios-outline",
        type: "line",
        source: "predios-src",
        minzoom: 13.5,
        paint: {
          "line-color": isDark ? "#0f172a" : "#ffffff",
          "line-width": 0.65,
          "line-opacity": 0.75,
        },
      });

      map.addLayer({
        id: "predios-selected",
        type: "line",
        source: "predios-src",
        filter: ["==", ["get", "id_predio"], selectedIdRef.current ?? ""],
        paint: {
          "line-color": isDark ? "#60a5fa" : "#1d4ed8",
          "line-width": 2.8,
        },
      });

      map.addLayer({
        id: "colegios-layer",
        type: "circle",
        source: "colegios-src",
        paint: {
          "circle-radius": 3.8,
          "circle-color": "#0d9488",
          "circle-stroke-width": 1.1,
          "circle-stroke-color": "#ffffff",
        },
      });

      map.addLayer({
        id: "comisarias-layer",
        type: "circle",
        source: "comisarias-src",
        paint: {
          "circle-radius": 6.2,
          "circle-color": "#2563eb",
          "circle-stroke-width": 2,
          "circle-stroke-color": "#ffffff",
        },
      });

      map.addLayer({
        id: "cenepred-layer",
        type: "circle",
        source: "cenepred-src",
        paint: {
          "circle-radius": 6.8,
          "circle-color": "#ef4444",
          "circle-stroke-width": 2,
          "circle-stroke-color": "#fef2f2",
        },
      });
    }

    const vis = capasVisiblesRef.current;
    const visPairs: Array<[CapaNombre, string[]]> = [
      ["cenepred", ["cenepred-layer"]],
      ["comisarias", ["comisarias-layer"]],
      ["colegios", ["colegios-layer"]],
      ["sectores", ["sectores-fill", "sectores-line"]],
    ];
    for (const [capa, layerIds] of visPairs) {
      const stateVis = vis[capa] ? "visible" : "none";
      for (const lid of layerIds) {
        if (map.getLayer(lid)) map.setLayoutProperty(lid, "visibility", stateVis);
      }
    }
  }, []);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: CARTO_STYLES[activeThemeRef.current],
      center: [-76.993, -11.985],
      zoom: 12.4,
      minZoom: 10.5,
      maxZoom: 18.5,
    });

    map.addControl(new maplibregl.NavigationControl({ showCompass: true }), "top-right");

    map.on("load", () => {
      loadedRef.current = true;
      map.fitBounds(SJL_BOUNDS, { padding: 28, duration: 0 });
    });

    map.on("style.load", () => {
      syncCustomLayers(map);
    });

    map.on("mousemove", "predios-fill", (e) => {
      const ft = e.features?.[0];
      if (!ft?.properties) return;
      const p = ft.properties as unknown as PredioProperties;
      map.getCanvas().style.cursor = "pointer";
      setTooltip({
        x: e.point.x,
        y: e.point.y,
        titulo: `Lote #${p.id_predio} · ${p.nom_local}`,
        subtitulo: `Ranking #${p.ranking_criticidad}`,
        prob: Number(p.prob_riesgo),
        pendiente: Number(p.pendiente_media),
        sector: String(p.sector),
      });
    });

    map.on("mouseleave", "predios-fill", () => {
      map.getCanvas().style.cursor = "";
      setTooltip(null);
    });

    map.on("click", "predios-fill", (e) => {
      const ft = e.features?.[0];
      if (!ft?.properties) return;
      const id = String((ft.properties as Record<string, unknown>).id_predio ?? "");
      if (id) onSelectRef.current(id);
    });

    for (const layerId of ["cenepred-layer", "comisarias-layer", "colegios-layer"]) {
      map.on("mousemove", layerId, (e) => {
        const ft = e.features?.[0];
        if (!ft?.properties) return;
        const props = ft.properties as Record<string, unknown>;
        map.getCanvas().style.cursor = "pointer";
        const titulo =
          layerId === "cenepred-layer"
            ? `Peligro CENEPRED: ${String(props.tipo_pel ?? "Movimiento en masa")}`
            : layerId === "comisarias-layer"
              ? `Comisaría: ${String(props.nombre ?? "PNP")}`
              : `Colegio MINEDU: ${String(props.CEN_EDU_L ?? props.NOMCPSIG ?? "I.E.")}`;
        const subtitulo =
          layerId === "cenepred-layer"
            ? `${String(props.peligro_ ?? "")} · ${String(props.paraje ?? "")}`
            : layerId === "comisarias-layer"
              ? String(props.direccion ?? "")
              : `Código Local: ${String(props.CODLOCAL ?? "N/D")}`;

        setTooltip({ x: e.point.x, y: e.point.y, titulo, subtitulo });
      });

      map.on("mouseleave", layerId, () => {
        map.getCanvas().style.cursor = "";
        setTooltip(null);
      });
    }

    mapRef.current = map;
    return () => {
      loadedRef.current = false;
      map.remove();
      mapRef.current = null;
    };
  }, [syncCustomLayers]);

  // Alternar estilo vectorial CARTO GL al cambiar tema preservando zoom y centro
  useEffect(() => {
    const map = mapRef.current;
    if (!map || activeThemeRef.current === theme) return;
    activeThemeRef.current = theme;
    map.setStyle(CARTO_STYLES[theme]);
  }, [theme]);

  // Sincronizar GeoJSON de predios filtrados
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loadedRef.current) return;
    const src = map.getSource("predios-src") as maplibregl.GeoJSONSource | undefined;
    if (!src) return;
    src.setData({
      type: "FeatureCollection",
      features: (prediosData?.features ?? []) as unknown as GeoJSON.Feature[],
    });
  }, [prediosData]);

  // Resaltar predio seleccionado
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loadedRef.current || !map.getLayer("predios-selected")) return;
    map.setFilter("predios-selected", [
      "==",
      ["get", "id_predio"],
      selectedId ?? "",
    ]);
  }, [selectedId]);

  // Sincronizar capas contextuales y visibilidad
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loadedRef.current) return;

    const mapSources: Array<{
      capa: CapaNombre;
      sourceId: string;
      layers: string[];
    }> = [
      { capa: "cenepred", sourceId: "cenepred-src", layers: ["cenepred-layer"] },
      { capa: "comisarias", sourceId: "comisarias-src", layers: ["comisarias-layer"] },
      { capa: "colegios", sourceId: "colegios-src", layers: ["colegios-layer"] },
      {
        capa: "sectores",
        sourceId: "sectores-src",
        layers: ["sectores-fill", "sectores-line"],
      },
    ];

    for (const item of mapSources) {
      const data = capasData[item.capa];
      const src = map.getSource(item.sourceId) as maplibregl.GeoJSONSource | undefined;
      if (src && data) {
        src.setData(data as unknown as GeoJSON.FeatureCollection);
      }
      const vis = capasVisibles[item.capa] ? "visible" : "none";
      for (const layerId of item.layers) {
        if (map.getLayer(layerId)) {
          map.setLayoutProperty(layerId, "visibility", vis);
        }
      }
    }
  }, [capasData, capasVisibles]);

  // Centrar mapa al seleccionar desde buscador, tabla o ficha
  useEffect(() => {
    if (!flyToTarget || !mapRef.current || !loadedRef.current) return;
    mapRef.current.flyTo({
      center: [flyToTarget.lng, flyToTarget.lat],
      zoom: flyToTarget.zoom ?? 16.2,
      duration: 650,
    });
  }, [flyToTarget]);

  const recentrarSJL = () => {
    mapRef.current?.fitBounds(SJL_BOUNDS, { padding: 28, duration: 550 });
  };

  const vacio = !loading && !error && prediosData !== null && prediosData.features.length === 0;
  const parcial =
    !loading &&
    !error &&
    prediosData !== null &&
    prediosData.total_filtrados > prediosData.features.length;

  return (
    <div className="relative flex-1 h-full min-h-[420px] bg-[var(--bg-canvas)] overflow-hidden">
      <div ref={containerRef} className="w-full h-full" />

      {/* Botón recentrar */}
      <button
        type="button"
        onClick={recentrarSJL}
        title="Ajustar vista a San Juan de Lurigancho"
        className="btn-tactile absolute top-[106px] right-2.5 z-10 w-[29px] h-[29px] rounded bg-[var(--bg-surface)] border border-[var(--border-strong)] shadow-xs flex items-center justify-center text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
      >
        <Compass className="w-4 h-4" />
      </button>

      {/* Estado Loading */}
      {loading && (
        <div className="absolute top-3 left-3 z-20 flex items-center gap-2 px-3 py-1.5 rounded-md bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-sm text-xs font-medium text-[var(--text-primary)]">
          <span className="w-3.5 h-3.5 rounded-full border-2 border-[var(--accent-primary)] border-t-transparent animate-spin" />
          <span>Actualizando predios catastrales...</span>
        </div>
      )}

      {/* Aviso Partial */}
      {parcial && prediosData && (
        <div className="absolute top-3 left-3 z-20 px-3 py-1.5 rounded-md bg-[var(--risk-warning-soft)] border border-amber-400/50 text-[11px] font-medium text-[var(--risk-warning)] shadow-xs tabular-nums">
          Mostrando {prediosData.features.length.toLocaleString("es-PE")} de{" "}
          {prediosData.total_filtrados.toLocaleString("es-PE")} predios filtrados
        </div>
      )}

      {/* Estado Error */}
      {error && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-slate-900/35 p-4">
          <div className="max-w-sm w-full rounded-lg bg-[var(--bg-surface)] border border-red-300/40 p-5 shadow-md text-center">
            <AlertCircle className="w-7 h-7 text-[var(--risk-critical)] mx-auto mb-2" />
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              Error al cargar la cartografía SSTD
            </h3>
            <p className="text-xs text-[var(--text-secondary)] mt-1 mb-4">{error}</p>
            <button
              type="button"
              onClick={onRetry}
              className="btn-tactile inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-[var(--accent-primary)] text-white text-xs font-medium cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Reintentar conexión</span>
            </button>
          </div>
        </div>
      )}

      {/* Estado Empty */}
      {vacio && (
        <div className="absolute inset-0 z-20 flex items-center justify-center pointer-events-none p-4">
          <div className="pointer-events-auto max-w-sm w-full rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-5 shadow-md text-center">
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              Ningún predio coincide con los filtros
            </h3>
            <p className="text-xs text-[var(--text-secondary)] mt-1 mb-4">
              Reduce el umbral mínimo de probabilidad o amplía las restricciones de pendiente y distancias.
            </p>
            <button
              type="button"
              onClick={onResetFiltros}
              className="btn-tactile inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-[var(--accent-primary)] text-white text-xs font-medium cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Restablecer filtros</span>
            </button>
          </div>
        </div>
      )}

      {/* Tooltip flotante */}
      {tooltip && (
        <div
          className="pointer-events-none absolute z-30 max-w-[270px] rounded-md bg-[#0f172a]/95 text-white px-2.5 py-2 shadow-md text-[11px] border border-slate-700"
          style={{
            left: Math.min(tooltip.x + 14, (containerRef.current?.clientWidth ?? 600) - 280),
            top: Math.max(tooltip.y - 12, 10),
          }}
        >
          <div className="font-semibold truncate">{tooltip.titulo}</div>
          <div className="text-slate-300 text-[10px] truncate">{tooltip.subtitulo}</div>
          {tooltip.prob !== undefined && (
            <div className="mt-1 pt-1 border-t border-slate-700 flex items-center justify-between gap-2 font-mono-tech tabular-nums text-[10px]">
              <span>Prob: {(tooltip.prob * 100).toFixed(1)}%</span>
              <span>Pend: {tooltip.pendiente?.toFixed(1)}°</span>
              <span>{tooltip.sector}</span>
            </div>
          )}
        </div>
      )}

      {/* Leyenda cartográfica compacta */}
      <div className="absolute bottom-3 left-3 z-10 rounded-md bg-[var(--bg-surface)]/95 border border-[var(--border-subtle)] px-3 py-2 shadow-xs text-[11px] space-y-1">
        <div className="font-semibold text-[var(--text-primary)] text-[10px] uppercase tracking-wide">
          Susceptibilidad predial
        </div>
        <div className="flex items-center gap-3 tabular-nums">
          <span className="flex items-center gap-1.5 text-[var(--text-secondary)]">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#d97706]" />
            0.50–0.69
          </span>
          <span className="flex items-center gap-1.5 text-[var(--text-secondary)]">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#dc2626]" />
            0.70–0.84
          </span>
          <span className="flex items-center gap-1.5 text-[var(--text-secondary)]">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#991b1b]" />
            ≥ 0.85
          </span>
        </div>
      </div>
    </div>
  );
}
