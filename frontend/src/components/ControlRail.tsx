import { useEffect, useRef, useState } from "react";
import {
  Building2,
  Layers,
  MapPin,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { fetchSugerencias } from "../services/api";
import type {
  BarridoUmbralItem,
  CapasVisibles,
  FiltrosState,
  SectorNombre,
  SugerenciaLocalidad,
  SugerenciaPredio,
} from "../types/sstd";

interface ControlRailProps {
  filtros: FiltrosState;
  searchInput: string;
  onSearchChange: (value: string) => void;
  onUpdateFiltros: (patch: Partial<FiltrosState>) => void;
  onResetFiltros: () => void;
  onSelectPredio: (id: string) => void;
  onFlyTo: (lng: number, lat: number, zoom?: number) => void;
  capas: CapasVisibles;
  onToggleCapa: (capa: keyof CapasVisibles) => void;
  barridoGanador: BarridoUmbralItem[];
  totalFiltrados: number;
  hayFiltrosActivos: boolean;
}

const PENDIENTES_OPCIONES = [
  { label: "Todas", value: 0 },
  { label: "> 20°", value: 20 },
  { label: "> 25°", value: 25 },
  { label: "> 30°", value: 30 },
];

const AGUA_OPCIONES: Array<{ label: string; value: number | null }> = [
  { label: "Todas", value: null },
  { label: "< 150 m", value: 150 },
  { label: "< 300 m", value: 300 },
  { label: "< 500 m", value: 500 },
];

const COMISARIA_OPCIONES: Array<{ label: string; value: number | null }> = [
  { label: "Todas", value: null },
  { label: "< 1.0 km", value: 1000 },
  { label: "< 1.5 km", value: 1500 },
  { label: "< 2.0 km", value: 2000 },
];

const SECTORES: Array<SectorNombre | null> = [
  null,
  "Norte",
  "Centro-Norte",
  "Centro",
  "Centro-Sur",
  "Sur",
];

const CAPAS_UI: Array<{ key: keyof CapasVisibles; label: string; dot: string }> = [
  { key: "cenepred", label: "Peligros CENEPRED", dot: "bg-[#dc2626]" },
  { key: "comisarias", label: "Comisarías PNP", dot: "bg-[#1d4ed8]" },
  { key: "colegios", label: "Colegios MINEDU", dot: "bg-[#0d9488]" },
  { key: "sectores", label: "Macrosectores SJL", dot: "bg-[#475569]" },
];

export function ControlRail({
  filtros,
  searchInput,
  onSearchChange,
  onUpdateFiltros,
  onResetFiltros,
  onSelectPredio,
  onFlyTo,
  capas,
  onToggleCapa,
  barridoGanador,
  totalFiltrados,
  hayFiltrosActivos,
}: ControlRailProps) {
  const [comboOpen, setComboOpen] = useState(false);
  const [sugerencias, setSugerencias] = useState<
    Array<SugerenciaLocalidad | SugerenciaPredio>
  >([]);
  const [modoSugerencia, setModoSugerencia] = useState<"localidad" | "predio">("localidad");
  const [loadingSug, setLoadingSug] = useState(false);
  const comboRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (comboRef.current && !comboRef.current.contains(e.target as Node)) {
        setComboOpen(false);
      }
    };
    document.addEventListener("mousedown", onOutside);
    return () => document.removeEventListener("mousedown", onOutside);
  }, []);

  useEffect(() => {
    if (!comboOpen) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setLoadingSug(true);
      fetchSugerencias(searchInput, controller.signal)
        .then((res) => {
          setModoSugerencia(res.modo);
          setSugerencias(res.sugerencias);
        })
        .catch(() => {
          // Ignorar abortos
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoadingSug(false);
        });
    }, 150);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [searchInput, comboOpen]);

  const umbralActual = Number(filtros.min_prob.toFixed(2));
  const metricUmbral = barridoGanador.find(
    (b) => Math.abs(b.Umbral - umbralActual) < 0.001,
  );
  const prediosUmbral = metricUmbral?.predios_priorizados_sjl ?? totalFiltrados;
  const jornadasEstimadas = Math.max(1, Math.ceil(prediosUmbral / 25));

  const elegirSugerencia = (item: SugerenciaLocalidad | SugerenciaPredio) => {
    setComboOpen(false);
    if (item.tipo === "localidad") {
      onSearchChange(item.nombre);
      onUpdateFiltros({ q: item.nombre });
      onFlyTo(item.lng, item.lat, 14.8);
    } else {
      onSearchChange(item.id_predio);
      onUpdateFiltros({ q: "" });
      onSelectPredio(item.id_predio);
      onFlyTo(item.lng, item.lat, 16.5);
    }
  };

  return (
    <aside className="w-full lg:w-[340px] shrink-0 bg-[var(--bg-surface)] border-r border-[var(--border-subtle)] overflow-y-auto flex flex-col">
      {/* Módulo 2: Simulador de Umbral Operativo */}
      <section className="p-4 border-b border-[var(--border-subtle)]">
        <div className="flex items-center justify-between gap-2 mb-2.5">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
            Simulador de Umbral Operativo
          </h2>
          {Math.abs(umbralActual - 0.7) > 0.001 && (
            <button
              type="button"
              onClick={() => onUpdateFiltros({ min_prob: 0.7 })}
              className="btn-tactile text-[11px] font-medium px-2 py-0.5 rounded bg-[var(--accent-soft)] text-[var(--accent-primary)] cursor-pointer"
            >
              Anclar p=0.70
            </button>
          )}
        </div>

        <div className="flex items-baseline justify-between mb-1.5">
          <span className="text-xs text-[var(--text-secondary)]">Umbral de decisión</span>
          <span className="font-mono-tech text-base font-semibold tabular-nums text-[var(--accent-primary)]">
            p ≥ {umbralActual.toFixed(2)}
          </span>
        </div>

        <input
          type="range"
          min={0.5}
          max={0.95}
          step={0.05}
          value={umbralActual}
          onChange={(e) => onUpdateFiltros({ min_prob: Number(e.target.value) })}
          aria-label="Umbral de probabilidad operativa"
          className="sstd-range"
        />

        <div className="flex justify-between text-[10px] font-mono-tech tabular-nums text-[var(--text-muted)] mt-1 mb-3">
          <span>0.50</span>
          <span>0.60</span>
          <span className="font-semibold text-[var(--accent-primary)]">0.70</span>
          <span>0.80</span>
          <span>0.95</span>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-2.5">
            <div className="text-[10px] text-[var(--text-muted)]">Predios SJL priorizados</div>
            <div className="text-sm font-semibold tabular-nums text-[var(--text-primary)] mt-0.5">
              {prediosUmbral.toLocaleString("es-PE")}
            </div>
          </div>
          <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-2.5">
            <div className="text-[10px] text-[var(--text-muted)]">Carga logística est.</div>
            <div className="text-sm font-semibold tabular-nums text-[var(--text-primary)] mt-0.5">
              {jornadasEstimadas} jornadas
            </div>
          </div>
          <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-2.5">
            <div className="text-[10px] text-[var(--text-muted)]">Precisión / Recall</div>
            <div className="text-xs font-semibold font-mono-tech tabular-nums text-[var(--text-primary)] mt-0.5">
              {metricUmbral
                ? `${(metricUmbral.Precision * 100).toFixed(1)}% / ${(metricUmbral.Recall * 100).toFixed(1)}%`
                : "—"}
            </div>
          </div>
          <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-2.5">
            <div className="text-[10px] text-[var(--text-muted)]">FP vs FN (Test Set)</div>
            <div className="text-xs font-semibold font-mono-tech tabular-nums mt-0.5">
              <span className="text-[var(--risk-warning)]">{metricUmbral?.FP ?? "—"} FP</span>
              <span className="text-[var(--text-muted)]"> · </span>
              <span className="text-[var(--risk-critical)]">{metricUmbral?.FN ?? "—"} FN</span>
            </div>
          </div>
        </div>
      </section>

      {/* Módulo 3: Panel de Filtrado Multicriterio + Combobox Territorial */}
      <section className="p-4 border-b border-[var(--border-subtle)] space-y-3.5">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)] flex items-center gap-1.5">
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Filtrado Multicriterio</span>
          </h2>
          {hayFiltrosActivos && (
            <button
              type="button"
              onClick={onResetFiltros}
              className="btn-tactile flex items-center gap-1 text-[11px] font-medium text-[var(--accent-primary)] hover:text-[var(--accent-primary-hover)] cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Limpiar</span>
            </button>
          )}
        </div>

        {/* Combobox Territorial Inteligente */}
        <div ref={comboRef} className="relative">
          <label
            htmlFor="buscador-predio"
            className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1"
          >
            Buscar localidad (letras) o ID catastral (dígitos)
          </label>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="buscador-predio"
              type="text"
              role="combobox"
              aria-expanded={comboOpen}
              aria-autocomplete="list"
              value={searchInput}
              onFocus={() => setComboOpen(true)}
              onKeyDown={(e) => {
                if (e.key === "Escape") setComboOpen(false);
              }}
              onChange={(e) => {
                onSearchChange(e.target.value);
                setComboOpen(true);
              }}
              placeholder="Ej. Campoy, Jicamarca o 1100..."
              className="w-full pl-8 pr-7 py-1.5 text-xs rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => {
                  onSearchChange("");
                  onUpdateFiltros({ q: "" });
                }}
                aria-label="Borrar búsqueda"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {comboOpen && (
            <div className="absolute left-0 right-0 mt-1 z-40 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-lg max-h-64 overflow-y-auto">
              <div className="px-2.5 py-1.5 border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)] flex items-center justify-between">
                <span>
                  {modoSugerencia === "predio"
                    ? "Coincidencias por ID Catastral"
                    : "Localidades / Urbanizaciones SJL"}
                </span>
                {loadingSug && <span>Buscando...</span>}
              </div>

              {sugerencias.length === 0 ? (
                <div className="px-3 py-3 text-xs text-[var(--text-muted)] text-center">
                  Sin coincidencias para "{searchInput}"
                </div>
              ) : (
                <ul role="listbox" className="divide-y divide-[var(--border-subtle)]">
                  {sugerencias.map((item) =>
                    item.tipo === "localidad" ? (
                      <li key={`loc-${item.nombre}`}>
                        <button
                          type="button"
                          onClick={() => elegirSugerencia(item)}
                          className="w-full px-2.5 py-2 text-left hover:bg-[var(--bg-subtle)] flex items-center justify-between gap-2 cursor-pointer"
                        >
                          <div className="min-w-0 flex items-center gap-2">
                            <Building2 className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0" />
                            <div className="min-w-0">
                              <div className="text-xs font-medium text-[var(--text-primary)] truncate">
                                {item.nombre}
                              </div>
                              <div className="text-[10px] text-[var(--text-muted)]">
                                Sector {item.sector} · {item.total_predios} lotes (p≥0.50)
                              </div>
                            </div>
                          </div>
                          <span className="shrink-0 text-[10px] font-mono-tech tabular-nums font-semibold px-1.5 py-0.5 rounded bg-[var(--risk-critical-soft)] text-[var(--risk-critical)]">
                            {item.criticos_p70} crít.
                          </span>
                        </button>
                      </li>
                    ) : (
                      <li key={`pred-${item.id_predio}`}>
                        <button
                          type="button"
                          onClick={() => elegirSugerencia(item)}
                          className="w-full px-2.5 py-2 text-left hover:bg-[var(--bg-subtle)] flex items-center justify-between gap-2 cursor-pointer"
                        >
                          <div className="min-w-0 flex items-center gap-2">
                            <MapPin className="w-3.5 h-3.5 text-[var(--risk-critical)] shrink-0" />
                            <div className="min-w-0">
                              <div className="text-xs font-mono-tech font-semibold text-[var(--text-primary)]">
                                Lote #{item.id_predio}
                              </div>
                              <div className="text-[10px] text-[var(--text-muted)] truncate">
                                {item.nom_local} · {item.pendiente_media.toFixed(1)}°
                              </div>
                            </div>
                          </div>
                          <span className="shrink-0 text-[10px] font-mono-tech tabular-nums font-semibold px-1.5 py-0.5 rounded bg-[var(--risk-critical-soft)] text-[var(--risk-critical)]">
                            {(item.prob_riesgo * 100).toFixed(1)}%
                          </span>
                        </button>
                      </li>
                    ),
                  )}
                </ul>
              )}
            </div>
          )}
        </div>

        {/* Pendiente crítica */}
        <div>
          <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1.5">
            Pendiente mínima del terreno (contexto físico)
          </span>
          <div className="grid grid-cols-4 gap-1.5">
            {PENDIENTES_OPCIONES.map((op) => {
              const active = filtros.min_pendiente === op.value;
              return (
                <button
                  key={op.value}
                  type="button"
                  onClick={() => onUpdateFiltros({ min_pendiente: op.value })}
                  className={`btn-tactile py-1.5 text-[11px] font-medium tabular-nums rounded border cursor-pointer ${
                    active
                      ? "bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]"
                      : "bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:bg-[var(--bg-subtle)]"
                  }`}
                >
                  {op.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Proximidad a tuberías de agua */}
        <div>
          <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1.5">
            Proximidad máxima a red SEDAPAL
          </span>
          <div className="grid grid-cols-4 gap-1.5">
            {AGUA_OPCIONES.map((op) => {
              const active = filtros.max_dist_agua === op.value;
              return (
                <button
                  key={op.label}
                  type="button"
                  onClick={() => onUpdateFiltros({ max_dist_agua: op.value })}
                  className={`btn-tactile py-1.5 text-[11px] font-medium tabular-nums rounded border cursor-pointer ${
                    active
                      ? "bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]"
                      : "bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:bg-[var(--bg-subtle)]"
                  }`}
                >
                  {op.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Distancia a comisarías */}
        <div>
          <span className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1.5">
            Distancia máxima a comisaría PNP
          </span>
          <div className="grid grid-cols-4 gap-1.5">
            {COMISARIA_OPCIONES.map((op) => {
              const active = filtros.max_dist_comisaria === op.value;
              return (
                <button
                  key={op.label}
                  type="button"
                  onClick={() => onUpdateFiltros({ max_dist_comisaria: op.value })}
                  className={`btn-tactile py-1.5 text-[11px] font-medium tabular-nums rounded border cursor-pointer ${
                    active
                      ? "bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]"
                      : "bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:bg-[var(--bg-subtle)]"
                  }`}
                >
                  {op.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Macrosector territorial */}
        <div>
          <label
            htmlFor="select-sector"
            className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1"
          >
            Macrosector territorial SJL
          </label>
          <select
            id="select-sector"
            value={filtros.sector ?? ""}
            onChange={(e) =>
              onUpdateFiltros({
                sector: e.target.value ? (e.target.value as SectorNombre) : null,
              })
            }
            className="w-full px-2.5 py-1.5 text-xs rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
          >
            {SECTORES.map((sec) => (
              <option key={sec ?? "all"} value={sec ?? ""}>
                {sec ?? "Todos los macrosectores"}
              </option>
            ))}
          </select>
        </div>
      </section>

      {/* Control de Capas Contextuales */}
      <section className="p-4 space-y-2">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)] flex items-center gap-1.5 mb-2">
          <Layers className="w-3.5 h-3.5" />
          <span>Capas Contextuales GIS</span>
        </h2>
        <div className="space-y-1.5">
          {CAPAS_UI.map(({ key, label, dot }) => (
            <label
              key={key}
              className="flex items-center justify-between px-2.5 py-1.5 rounded-md border border-[var(--border-subtle)] hover:bg-[var(--bg-subtle)] cursor-pointer text-xs"
            >
              <span className="flex items-center gap-2 text-[var(--text-primary)]">
                <span className={`w-2.5 h-2.5 rounded-full ${dot}`} />
                <span>{label}</span>
              </span>
              <input
                type="checkbox"
                checked={capas[key]}
                onChange={() => onToggleCapa(key)}
                className="accent-[var(--accent-primary)] w-3.5 h-3.5 cursor-pointer"
              />
            </label>
          ))}
        </div>
      </section>
    </aside>
  );
}
