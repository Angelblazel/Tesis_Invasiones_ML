import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowUpDown,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Eye,
  FileDown,
  MapPin,
  RotateCcw,
} from "lucide-react";
import type { FiltrosState, PredioFeature } from "../types/sstd";

interface PriorizacionTableProps {
  features: PredioFeature[];
  totalFiltrados: number;
  loading: boolean;
  filtros: FiltrosState;
  onUpdateFiltros: (patch: Partial<FiltrosState>) => void;
  onResetFiltros: () => void;
  selectedId: string | null;
  rutaIds: Set<string>;
  onToggleRuta: (id: string) => void;
  onToggleMultipleRuta: (ids: string[], add: boolean) => void;
  onClearRuta: () => void;
  onInspectPredio: (id: string) => void;
  onLocatePredio: (id: string, lng: number, lat: number) => void;
  onExportarRuta: (opts: {
    formato: "csv" | "pdf";
    cuadrilla: string;
    maxItems: number;
  }) => Promise<void>;
  exportando: boolean;
  exportMessage: { tipo: "ok" | "error"; texto: string } | null;
}

type SortKey =
  | "ranking_criticidad"
  | "prob_riesgo"
  | "pendiente_media"
  | "dist_tuberia_agua"
  | "dist_comisaria"
  | "t_total";

const PAGE_SIZE = 50;

const CUADRILLAS_SUGERIDAS = [
  "Cuadrilla Municipal SJL-01 (Zona Norte - Canto Grande)",
  "Cuadrilla Municipal SJL-02 (Zona Centro - Jicamarca)",
  "Cuadrilla Municipal SJL-03 (Zona Sur - Campoy)",
  "Brigada Serenazgo Preventivo SJL",
  "Inspección Técnica Defensa Civil SJL",
];

function parseOptionalNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const num = Number(trimmed);
  return Number.isFinite(num) && num >= 0 ? num : null;
}

export function PriorizacionTable({
  features,
  totalFiltrados,
  loading,
  filtros,
  onUpdateFiltros,
  onResetFiltros,
  selectedId,
  rutaIds,
  onToggleRuta,
  onToggleMultipleRuta,
  onClearRuta,
  onInspectPredio,
  onLocatePredio,
  onExportarRuta,
  exportando,
  exportMessage,
}: PriorizacionTableProps) {
  // Orden inicial por probabilidad descendente (Rank #1 arriba)
  const [sortKey, setSortKey] = useState<SortKey>("prob_riesgo");
  const [sortAsc, setSortAsc] = useState<boolean>(false);
  const [page, setPage] = useState<number>(0);

  const [cuadrilla, setCuadrilla] = useState<string>(CUADRILLAS_SUGERIDAS[0]);
  const [cuadrillaOpen, setCuadrillaOpen] = useState<boolean>(false);
  const cuadrillaRef = useRef<HTMLDivElement | null>(null);

  const [formato, setFormato] = useState<"csv" | "pdf">("pdf");
  const [maxItems, setMaxItems] = useState<number>(100);

  // Estado local de rangos Min/Max para permitir escritura fluida y validación min <= max
  const [draftRanges, setDraftRanges] = useState({
    minProbPct: String(Math.round(filtros.min_prob * 100)),
    maxProbPct: String(Math.round(filtros.max_prob * 100)),
    minPend: filtros.min_pendiente > 0 ? String(filtros.min_pendiente) : "",
    maxPend: filtros.max_pendiente !== null ? String(filtros.max_pendiente) : "",
    minAgua: filtros.min_dist_agua !== null ? String(filtros.min_dist_agua) : "",
    maxAgua: filtros.max_dist_agua !== null ? String(filtros.max_dist_agua) : "",
    minComis: filtros.min_dist_comisaria !== null ? String(filtros.min_dist_comisaria) : "",
    maxComis: filtros.max_dist_comisaria !== null ? String(filtros.max_dist_comisaria) : "",
    minPob: filtros.min_pob !== null ? String(filtros.min_pob) : "",
    maxPob: filtros.max_pob !== null ? String(filtros.max_pob) : "",
  });

  // Sincronizar cuando cambian los filtros externos (ej. slider lateral o botón limpiar)
  useEffect(() => {
    setDraftRanges({
      minProbPct: String(Math.round(filtros.min_prob * 100)),
      maxProbPct: String(Math.round(filtros.max_prob * 100)),
      minPend: filtros.min_pendiente > 0 ? String(filtros.min_pendiente) : "",
      maxPend: filtros.max_pendiente !== null ? String(filtros.max_pendiente) : "",
      minAgua: filtros.min_dist_agua !== null ? String(filtros.min_dist_agua) : "",
      maxAgua: filtros.max_dist_agua !== null ? String(filtros.max_dist_agua) : "",
      minComis: filtros.min_dist_comisaria !== null ? String(filtros.min_dist_comisaria) : "",
      maxComis: filtros.max_dist_comisaria !== null ? String(filtros.max_dist_comisaria) : "",
      minPob: filtros.min_pob !== null ? String(filtros.min_pob) : "",
      maxPob: filtros.max_pob !== null ? String(filtros.max_pob) : "",
    });
  }, [filtros]);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (cuadrillaRef.current && !cuadrillaRef.current.contains(e.target as Node)) {
        setCuadrillaOpen(false);
      }
    };
    document.addEventListener("mousedown", onOutside);
    return () => document.removeEventListener("mousedown", onOutside);
  }, []);

  const validationError = useMemo(() => {
    const minProb = Number(draftRanges.minProbPct || 50);
    const maxProb = Number(draftRanges.maxProbPct || 100);
    if (minProb < 50 || maxProb > 100 || minProb > maxProb) {
      return "Probabilidad debe estar entre 50% y 100%, con mínimo ≤ máximo.";
    }
    const pairs: Array<[string, number | null, number | null]> = [
      ["Pendiente", parseOptionalNumber(draftRanges.minPend), parseOptionalNumber(draftRanges.maxPend)],
      ["Agua", parseOptionalNumber(draftRanges.minAgua), parseOptionalNumber(draftRanges.maxAgua)],
      ["Comisaría", parseOptionalNumber(draftRanges.minComis), parseOptionalNumber(draftRanges.maxComis)],
      ["Población", parseOptionalNumber(draftRanges.minPob), parseOptionalNumber(draftRanges.maxPob)],
    ];
    for (const [label, lo, hi] of pairs) {
      if (lo !== null && hi !== null && lo > hi) {
        return `Rango inválido en ${label}: mínimo (${lo}) > máximo (${hi}).`;
      }
    }
    return null;
  }, [draftRanges]);

  const applyRangeChange = (next: typeof draftRanges) => {
    setDraftRanges(next);
    const minProbPct = Math.max(50, Math.min(95, Number(next.minProbPct || 50)));
    const maxProbPct = Math.max(50, Math.min(100, Number(next.maxProbPct || 100)));
    const minPend = parseOptionalNumber(next.minPend) ?? 0;
    const maxPend = parseOptionalNumber(next.maxPend);
    const minAgua = parseOptionalNumber(next.minAgua);
    const maxAgua = parseOptionalNumber(next.maxAgua);
    const minComis = parseOptionalNumber(next.minComis);
    const maxComis = parseOptionalNumber(next.maxComis);
    const minPob = parseOptionalNumber(next.minPob);
    const maxPob = parseOptionalNumber(next.maxPob);

    const invalid =
      minProbPct > maxProbPct ||
      (maxPend !== null && minPend > maxPend) ||
      (minAgua !== null && maxAgua !== null && minAgua > maxAgua) ||
      (minComis !== null && maxComis !== null && minComis > maxComis) ||
      (minPob !== null && maxPob !== null && minPob > maxPob);

    if (invalid) return;

    setPage(0);
    onUpdateFiltros({
      min_prob: minProbPct / 100,
      max_prob: maxProbPct / 100,
      min_pendiente: minPend,
      max_pendiente: maxPend,
      min_dist_agua: minAgua,
      max_dist_agua: maxAgua !== null && maxAgua > 0 ? maxAgua : null,
      min_dist_comisaria: minComis,
      max_dist_comisaria: maxComis !== null && maxComis > 0 ? maxComis : null,
      min_pob: minPob !== null ? Math.round(minPob) : null,
      max_pob: maxPob !== null ? Math.round(maxPob) : null,
    });
  };

  const sorted = useMemo(() => {
    const copy = [...features];
    copy.sort((a, b) => {
      const va = a.properties[sortKey];
      const vb = b.properties[sortKey];
      if (va !== vb) return sortAsc ? va - vb : vb - va;
      return b.properties.pendiente_media - a.properties.pendiente_media;
    });
    return copy;
  }, [features, sortKey, sortAsc]);

  const totalPages = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const visible = sorted.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);

  const visibleIds = visible.map((f) => f.properties.id_predio);
  const allVisibleSelected =
    visibleIds.length > 0 && visibleIds.every((id) => rutaIds.has(id));

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortAsc(!sortAsc);
    } else {
      setSortKey(key);
      setSortAsc(key === "ranking_criticidad" || key === "dist_tuberia_agua");
    }
    setPage(0);
  };

  const renderSortHeader = (label: string, key: SortKey) => (
    <button
      type="button"
      onClick={() => toggleSort(key)}
      className="inline-flex items-center gap-1 font-semibold text-[11px] uppercase tracking-wide text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
    >
      <span>{label}</span>
      <ArrowUpDown
        className={`w-3 h-3 ${sortKey === key ? "text-[var(--accent-primary)]" : "opacity-40"}`}
      />
    </button>
  );

  return (
    <div className="flex-1 flex flex-col min-w-0 bg-[var(--bg-canvas)] overflow-hidden">
      {/* Barra operativa de exportación y Combobox de Cuadrilla */}
      <div className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] px-4 py-3 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div>
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            Priorización Catastral y Hojas de Ruta
          </h2>
          <p className="text-xs text-[var(--text-secondary)] tabular-nums">
            <span className="font-semibold text-[var(--text-primary)]">
              {totalFiltrados.toLocaleString("es-PE")}
            </span>{" "}
            predios resultantes ·{" "}
            <span className="font-medium text-[var(--accent-primary)]">
              {rutaIds.size} seleccionados manualmente
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {rutaIds.size > 0 && (
            <button
              type="button"
              onClick={onClearRuta}
              className="btn-tactile px-2.5 py-1.5 rounded-md border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
            >
              Limpiar selección ({rutaIds.size})
            </button>
          )}

          {/* Combobox editable de Cuadrilla Municipal */}
          <div ref={cuadrillaRef} className="relative">
            <div className="flex items-center">
              <input
                type="text"
                role="combobox"
                aria-expanded={cuadrillaOpen}
                aria-label="Cuadrilla municipal asignada"
                value={cuadrilla}
                onFocus={() => setCuadrillaOpen(true)}
                onChange={(e) => setCuadrilla(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") setCuadrillaOpen(false);
                }}
                placeholder="Seleccionar o escribir cuadrilla..."
                className="w-72 pl-2.5 pr-7 py-1.5 text-xs rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
              />
              <button
                type="button"
                aria-label="Desplegar cuadrillas sugeridas"
                onClick={() => setCuadrillaOpen((o) => !o)}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer p-0.5"
              >
                <ChevronDown className="w-3.5 h-3.5" />
              </button>
            </div>
            {cuadrillaOpen && (
              <ul
                role="listbox"
                className="absolute left-0 right-0 mt-1 z-40 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-lg max-h-52 overflow-y-auto divide-y divide-[var(--border-subtle)]"
              >
                {CUADRILLAS_SUGERIDAS.map((op) => (
                  <li key={op}>
                    <button
                      type="button"
                      onClick={() => {
                        setCuadrilla(op);
                        setCuadrillaOpen(false);
                      }}
                      className="w-full px-3 py-2 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
                    >
                      {op}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {rutaIds.size === 0 && (
            <select
              value={maxItems}
              onChange={(e) => setMaxItems(Number(e.target.value))}
              aria-label="Cantidad máxima de predios a exportar"
              className="px-2 py-1.5 text-xs rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] tabular-nums"
            >
              <option value={25}>Top 25</option>
              <option value={50}>Top 50</option>
              <option value={100}>Top 100</option>
              <option value={250}>Top 250</option>
              <option value={500}>Top 500</option>
            </select>
          )}

          <select
            value={formato}
            onChange={(e) => setFormato(e.target.value as "csv" | "pdf")}
            aria-label="Formato de hoja de ruta"
            className="px-2.5 py-1.5 text-xs rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium"
          >
            <option value="pdf">PDF Operativo</option>
            <option value="csv">CSV Tabular</option>
          </select>

          <button
            type="button"
            disabled={exportando || (features.length === 0 && rutaIds.size === 0)}
            onClick={() => onExportarRuta({ formato, cuadrilla, maxItems })}
            className="btn-tactile flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] disabled:opacity-50 text-white text-xs font-medium cursor-pointer"
          >
            <FileDown className="w-3.5 h-3.5" />
            <span>
              {exportando
                ? "Exportando..."
                : rutaIds.size > 0
                  ? `Descargar ${formato.toUpperCase()} (${rutaIds.size})`
                  : `Descargar Top ${Math.min(maxItems, features.length)} (${formato.toUpperCase()})`}
            </span>
          </button>
        </div>
      </div>

      {/* Barra de Filtros Min/Max */}
      <div className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] px-4 py-2.5 flex flex-wrap items-end gap-3 text-[11px] shrink-0">
        <div>
          <span className="block text-[10px] font-medium text-[var(--text-muted)] mb-1">
            Probabilidad (%) [50–100]
          </span>
          <div className="flex items-center gap-1 font-mono-tech tabular-nums">
            <input
              type="number"
              min={50}
              max={95}
              step={5}
              value={draftRanges.minProbPct}
              onChange={(e) =>
                applyRangeChange({ ...draftRanges, minProbPct: e.target.value })
              }
              aria-label="Probabilidad mínima en porcentaje"
              className="w-14 px-1.5 py-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
            />
            <span className="text-[var(--text-muted)]">–</span>
            <input
              type="number"
              min={50}
              max={100}
              step={5}
              value={draftRanges.maxProbPct}
              onChange={(e) =>
                applyRangeChange({ ...draftRanges, maxProbPct: e.target.value })
              }
              aria-label="Probabilidad máxima en porcentaje"
              className="w-14 px-1.5 py-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
            />
          </div>
        </div>

        <div>
          <span className="block text-[10px] font-medium text-[var(--text-muted)] mb-1">
            Pendiente (°)
          </span>
          <div className="flex items-center gap-1 font-mono-tech tabular-nums">
            <input
              type="number"
              min={0}
              max={90}
              placeholder="Min"
              value={draftRanges.minPend}
              onChange={(e) =>
                applyRangeChange({ ...draftRanges, minPend: e.target.value })
              }
              aria-label="Pendiente mínima"
              className="w-14 px-1.5 py-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
            />
            <span className="text-[var(--text-muted)]">–</span>
            <input
              type="number"
              min={0}
              max={90}
              placeholder="Max"
              value={draftRanges.maxPend}
              onChange={(e) =>
                applyRangeChange({ ...draftRanges, maxPend: e.target.value })
              }
              aria-label="Pendiente máxima"
              className="w-14 px-1.5 py-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
            />
          </div>
        </div>

        <div>
          <span className="block text-[10px] font-medium text-[var(--text-muted)] mb-1">
            Dist. Agua (m)
          </span>
          <div className="flex items-center gap-1 font-mono-tech tabular-nums">
            <input
              type="number"
              min={0}
              placeholder="Min"
              value={draftRanges.minAgua}
              onChange={(e) =>
                applyRangeChange({ ...draftRanges, minAgua: e.target.value })
              }
              aria-label="Distancia mínima a agua"
              className="w-16 px-1.5 py-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
            />
            <span className="text-[var(--text-muted)]">–</span>
            <input
              type="number"
              min={1}
              placeholder="Max"
              value={draftRanges.maxAgua}
              onChange={(e) =>
                applyRangeChange({ ...draftRanges, maxAgua: e.target.value })
              }
              aria-label="Distancia máxima a agua"
              className="w-16 px-1.5 py-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
            />
          </div>
        </div>

        <div>
          <span className="block text-[10px] font-medium text-[var(--text-muted)] mb-1">
            Dist. Comisaría (m)
          </span>
          <div className="flex items-center gap-1 font-mono-tech tabular-nums">
            <input
              type="number"
              min={0}
              placeholder="Min"
              value={draftRanges.minComis}
              onChange={(e) =>
                applyRangeChange({ ...draftRanges, minComis: e.target.value })
              }
              aria-label="Distancia mínima a comisaría"
              className="w-16 px-1.5 py-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
            />
            <span className="text-[var(--text-muted)]">–</span>
            <input
              type="number"
              min={1}
              placeholder="Max"
              value={draftRanges.maxComis}
              onChange={(e) =>
                applyRangeChange({ ...draftRanges, maxComis: e.target.value })
              }
              aria-label="Distancia máxima a comisaría"
              className="w-16 px-1.5 py-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
            />
          </div>
        </div>

        <div>
          <span className="block text-[10px] font-medium text-[var(--text-muted)] mb-1">
            Población (hab.)
          </span>
          <div className="flex items-center gap-1 font-mono-tech tabular-nums">
            <input
              type="number"
              min={0}
              placeholder="Min"
              value={draftRanges.minPob}
              onChange={(e) =>
                applyRangeChange({ ...draftRanges, minPob: e.target.value })
              }
              aria-label="Población mínima"
              className="w-16 px-1.5 py-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
            />
            <span className="text-[var(--text-muted)]">–</span>
            <input
              type="number"
              min={0}
              placeholder="Max"
              value={draftRanges.maxPob}
              onChange={(e) =>
                applyRangeChange({ ...draftRanges, maxPob: e.target.value })
              }
              aria-label="Población máxima"
              className="w-16 px-1.5 py-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
            />
          </div>
        </div>

        <button
          type="button"
          onClick={onResetFiltros}
          className="btn-tactile ml-auto flex items-center gap-1 px-2.5 py-1 rounded border border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
        >
          <RotateCcw className="w-3 h-3" />
          <span>Limpiar rangos</span>
        </button>
      </div>

      {validationError && (
        <div className="px-4 py-2 text-xs border-b bg-[var(--risk-critical-soft)] border-red-300/40 text-[var(--risk-critical)] flex items-center gap-2">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <span>{validationError}</span>
        </div>
      )}

      {exportMessage && (
        <div
          className={`px-4 py-2 text-xs border-b ${
            exportMessage.tipo === "ok"
              ? "bg-[var(--risk-stable-soft)] border-emerald-300/40 text-[var(--risk-stable)]"
              : "bg-[var(--risk-critical-soft)] border-red-300/40 text-[var(--risk-critical)]"
          }`}
        >
          {exportMessage.texto}
        </div>
      )}

      {/* Tabla */}
      <div className="flex-1 overflow-auto p-4">
        <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden">
          {loading ? (
            <div className="p-6 space-y-2.5 animate-pulse">
              {Array.from({ length: 8 }).map((_, i) => (
                <div key={i} className="h-8 rounded bg-[var(--bg-subtle)]" />
              ))}
            </div>
          ) : visible.length === 0 ? (
            <div className="p-10 text-center text-xs text-[var(--text-secondary)]">
              No hay predios que cumplan los rangos actuales. Ajusta los filtros Min/Max.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-[var(--bg-subtle)] border-b border-[var(--border-subtle)]">
                  <tr>
                    <th className="py-2.5 px-3 w-9">
                      <input
                        type="checkbox"
                        checked={allVisibleSelected}
                        onChange={() =>
                          onToggleMultipleRuta(visibleIds, !allVisibleSelected)
                        }
                        aria-label="Seleccionar página actual"
                        className="accent-[var(--accent-primary)] cursor-pointer"
                      />
                    </th>
                    <th className="py-2.5 px-3">{renderSortHeader("Rank", "ranking_criticidad")}</th>
                    <th className="py-2.5 px-3 text-[11px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                      ID / Localidad
                    </th>
                    <th className="py-2.5 px-3 text-[11px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                      Sector
                    </th>
                    <th className="py-2.5 px-3">{renderSortHeader("Prob.", "prob_riesgo")}</th>
                    <th className="py-2.5 px-3">{renderSortHeader("Pend.", "pendiente_media")}</th>
                    <th className="py-2.5 px-3">{renderSortHeader("Agua", "dist_tuberia_agua")}</th>
                    <th className="py-2.5 px-3">{renderSortHeader("Comis.", "dist_comisaria")}</th>
                    <th className="py-2.5 px-3">{renderSortHeader("Pob.", "t_total")}</th>
                    <th className="py-2.5 px-3 text-[11px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                      Factor Principal
                    </th>
                    <th className="py-2.5 px-3 text-right text-[11px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                      Acciones
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {visible.map((ft) => {
                    const p = ft.properties;
                    const checked = rutaIds.has(p.id_predio);
                    const isSelected = selectedId === p.id_predio;
                    return (
                      <tr
                        key={p.id_predio}
                        className={`hover:bg-[var(--bg-subtle)] ${
                          isSelected ? "bg-[var(--accent-soft)]" : ""
                        }`}
                      >
                        <td className="py-2 px-3">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => onToggleRuta(p.id_predio)}
                            aria-label={`Seleccionar predio ${p.id_predio}`}
                            className="accent-[var(--accent-primary)] cursor-pointer"
                          />
                        </td>
                        <td className="py-2 px-3 font-mono-tech tabular-nums font-medium text-[var(--text-primary)]">
                          #{p.ranking_criticidad}
                        </td>
                        <td className="py-2 px-3 max-w-[230px]">
                          <button
                            type="button"
                            onClick={() => onInspectPredio(p.id_predio)}
                            className="text-left hover:underline cursor-pointer w-full"
                          >
                            <div className="font-mono-tech font-semibold text-[var(--accent-primary)]">
                              {p.id_predio}
                            </div>
                            <div className="text-[11px] text-[var(--text-secondary)] truncate">
                              {p.nom_local}
                            </div>
                          </button>
                        </td>
                        <td className="py-2 px-3 whitespace-nowrap text-[var(--text-secondary)]">
                          {p.sector}
                        </td>
                        <td className="py-2 px-3 whitespace-nowrap tabular-nums">
                          <span
                            className={`inline-block px-1.5 py-0.5 rounded font-mono-tech font-semibold text-[11px] ${
                              p.prob_riesgo >= 0.7
                                ? "bg-[var(--risk-critical-soft)] text-[var(--risk-critical)]"
                                : "bg-[var(--risk-warning-soft)] text-[var(--risk-warning)]"
                            }`}
                          >
                            {(p.prob_riesgo * 100).toFixed(1)}%
                          </span>
                        </td>
                        <td className="py-2 px-3 font-mono-tech tabular-nums text-[var(--text-primary)] whitespace-nowrap">
                          {p.pendiente_media.toFixed(1)}°
                        </td>
                        <td className="py-2 px-3 font-mono-tech tabular-nums text-[var(--text-secondary)] whitespace-nowrap">
                          {p.dist_tuberia_agua.toFixed(0)} m
                        </td>
                        <td className="py-2 px-3 font-mono-tech tabular-nums text-[var(--text-secondary)] whitespace-nowrap">
                          {p.dist_comisaria.toFixed(0)} m
                        </td>
                        <td className="py-2 px-3 font-mono-tech tabular-nums text-[var(--text-secondary)] whitespace-nowrap">
                          {p.t_total}
                        </td>
                        <td className="py-2 px-3 max-w-[190px] truncate text-[var(--text-secondary)]">
                          {p.factor_principal}
                        </td>
                        <td className="py-2 px-3 text-right whitespace-nowrap space-x-1">
                          <button
                            type="button"
                            onClick={() => onInspectPredio(p.id_predio)}
                            title="Ver explicabilidad local (XAI)"
                            className="btn-tactile inline-flex items-center gap-1 px-2 py-1 rounded border border-[var(--border-subtle)] hover:bg-[var(--bg-subtle)] text-[11px] text-[var(--text-primary)] cursor-pointer"
                          >
                            <Eye className="w-3 h-3" />
                            <span>XAI</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onLocatePredio(p.id_predio, p.longitud, p.latitud)
                            }
                            title="Ubicar en el mapa"
                            className="btn-tactile inline-flex items-center gap-1 px-2 py-1 rounded border border-[var(--border-subtle)] hover:bg-[var(--bg-subtle)] text-[11px] text-[var(--accent-primary)] cursor-pointer"
                          >
                            <MapPin className="w-3 h-3" />
                            <span>Mapa</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Paginación */}
      <div className="bg-[var(--bg-surface)] border-t border-[var(--border-subtle)] px-4 py-2.5 flex items-center justify-between text-xs text-[var(--text-secondary)] shrink-0 tabular-nums">
        <span>
          Página {safePage + 1} de {totalPages} ({sorted.length.toLocaleString("es-PE")} registros)
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={safePage === 0}
            onClick={() => setPage((p) => Math.max(0, p - 1))}
            className="btn-tactile px-2.5 py-1 rounded border border-[var(--border-subtle)] disabled:opacity-40 hover:bg-[var(--bg-subtle)] cursor-pointer flex items-center gap-1"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            <span>Anterior</span>
          </button>
          <button
            type="button"
            disabled={safePage >= totalPages - 1}
            onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
            className="btn-tactile px-2.5 py-1 rounded border border-[var(--border-subtle)] disabled:opacity-40 hover:bg-[var(--bg-subtle)] cursor-pointer flex items-center gap-1"
          >
            <span>Siguiente</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
