import { useEffect } from "react";
import {
  AlertTriangle,
  CheckSquare,
  Crosshair,
  FileDown,
  PlusSquare,
  RefreshCw,
  X,
} from "lucide-react";
import type { DetallePredioResponse } from "../types/sstd";

interface PredioDrawerProps {
  open: boolean;
  loading: boolean;
  error: string | null;
  detalle: DetallePredioResponse | null;
  estaEnRuta: boolean;
  onClose: () => void;
  onRetry: () => void;
  onToggleRuta: (id: string) => void;
  onCentrarMapa: (lng: number, lat: number) => void;
  onDescargarFichaPdf: (id: string) => void;
}

export function PredioDrawer({
  open,
  loading,
  error,
  detalle,
  estaEnRuta,
  onClose,
  onRetry,
  onToggleRuta,
  onCentrarMapa,
  onDescargarFichaPdf,
}: PredioDrawerProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  const predio = detalle?.predio;
  const maxAbsZ = detalle
    ? Math.max(1.5, ...detalle.explicabilidad_local.map((x) => Math.abs(x.z_score_riesgo)))
    : 2;

  return (
    <aside
      aria-label="Ficha Técnica y Explicabilidad Local"
      className={`drawer-panel fixed lg:absolute top-14 lg:top-0 right-0 bottom-0 w-full sm:w-[420px] z-30 bg-[var(--bg-surface)] border-l border-[var(--border-subtle)] shadow-xl flex flex-col ${
        open ? "translate-x-0 opacity-100" : "translate-x-full opacity-0 pointer-events-none"
      }`}
    >
      <div className="px-4 py-3 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2 shrink-0">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-[var(--text-primary)] truncate">
            {predio ? `Lote Catastral #${predio.id_predio}` : "Ficha Técnica Predial"}
          </h2>
          {predio && (
            <p className="text-xs text-[var(--text-secondary)] truncate">
              {predio.nom_local} · Sector {predio.sector}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar ficha predial"
          className="btn-tactile p-1.5 rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {loading && (
          <div className="space-y-3 animate-pulse">
            <div className="h-20 rounded-md bg-[var(--bg-subtle)]" />
            <div className="h-16 rounded-md bg-[var(--bg-subtle)]" />
            <div className="h-52 rounded-md bg-[var(--bg-subtle)]" />
          </div>
        )}

        {!loading && error && (
          <div className="rounded-md border border-red-400/40 bg-[var(--risk-critical-soft)] p-4 text-center">
            <AlertTriangle className="w-6 h-6 text-[var(--risk-critical)] mx-auto mb-1.5" />
            <p className="text-xs text-[var(--text-primary)] mb-3">{error}</p>
            <button
              type="button"
              onClick={onRetry}
              className="btn-tactile inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[var(--risk-critical)] text-white text-xs font-medium cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Reintentar</span>
            </button>
          </div>
        )}

        {!loading && !error && detalle && predio && (
          <>
            {/* Resumen de riesgo y ranking */}
            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-md border border-[var(--border-subtle)] p-3 bg-[var(--bg-subtle)]">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[11px] text-[var(--text-muted)]">Susceptibilidad</span>
                  <span
                    className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                      predio.nivel_riesgo === "Critico"
                        ? "bg-[var(--risk-critical-soft)] text-[var(--risk-critical)]"
                        : "bg-[var(--risk-warning-soft)] text-[var(--risk-warning)]"
                    }`}
                  >
                    {predio.nivel_riesgo === "Critico" ? "Crítico" : "Preventivo"}
                  </span>
                </div>
                <div className="text-xl font-semibold tabular-nums text-[var(--text-primary)] mt-1">
                  {(predio.prob_riesgo * 100).toFixed(2)}%
                </div>
              </div>

              <div className="rounded-md border border-[var(--border-subtle)] p-3 bg-[var(--bg-subtle)]">
                <span className="text-[11px] text-[var(--text-muted)]">Ranking Distrital SJL</span>
                <div className="text-xl font-semibold tabular-nums text-[var(--text-primary)] mt-1">
                  #{predio.ranking_criticidad.toLocaleString("es-PE")}
                </div>
              </div>
            </div>

            {/* Coordenadas geodésicas */}
            <div className="rounded-md border border-[var(--border-subtle)] p-3 text-xs space-y-1">
              <div className="flex justify-between gap-2">
                <span className="text-[var(--text-muted)]">WGS84 (Lat, Lon)</span>
                <span className="font-mono-tech tabular-nums text-[var(--text-primary)]">
                  {predio.latitud.toFixed(6)}, {predio.longitud.toFixed(6)}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[var(--text-muted)]">UTM 18S (E, N)</span>
                <span className="font-mono-tech tabular-nums text-[var(--text-primary)]">
                  {predio.utm_este.toFixed(2)}, {predio.utm_norte.toFixed(2)}
                </span>
              </div>
            </div>

            {/* Explicación textual automática */}
            <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3">
              <div className="text-[11px] font-semibold text-[var(--text-primary)] mb-1">
                Factor Principal: {predio.factor_principal}
              </div>
              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                {predio.explicacion_local}
              </p>
            </div>

            {/* Interpretabilidad Local vs Mediana Distrital */}
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)] mb-2.5">
                Perfil Local vs. Mediana SJL (71,704 predios)
              </h3>
              <div className="space-y-2.5">
                {detalle.explicabilidad_local.map((item) => {
                  const pctBar = Math.min(100, (Math.abs(item.z_score_riesgo) / maxAbsZ) * 100);
                  const positivo = item.z_score_riesgo >= 0;
                  return (
                    <div
                      key={item.variable}
                      className="rounded-md border border-[var(--border-subtle)] p-2.5 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-medium text-[var(--text-primary)] truncate">
                          {item.etiqueta}
                        </span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--bg-subtle)] text-[var(--text-muted)] shrink-0">
                          {item.es_predictor_ml ? "Predictor ML" : "Contexto físico"}
                        </span>
                      </div>

                      <div className="flex items-center justify-between text-[11px] font-mono-tech tabular-nums">
                        <span className="font-semibold text-[var(--text-primary)]">
                          Predio: {item.valor_predio.toLocaleString("es-PE")} {item.unidad}
                        </span>
                        <span className="text-[var(--text-muted)]">
                          Mediana: {item.mediana_distrital.toLocaleString("es-PE")} {item.unidad} (
                          {item.diferencia_pct_mediana >= 0 ? "+" : ""}
                          {item.diferencia_pct_mediana.toFixed(1)}%)
                        </span>
                      </div>

                      <div className="h-1.5 w-full rounded-full bg-[var(--bg-subtle)] overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            positivo ? "bg-[var(--risk-critical)]" : "bg-[var(--risk-stable)]"
                          }`}
                          style={{ width: `${Math.max(8, pctBar)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </>
        )}
      </div>

      {predio && (
        <div className="p-3 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] flex flex-wrap gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onCentrarMapa(predio.longitud, predio.latitud)}
            className="btn-tactile flex-1 flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-md border border-[var(--border-subtle)] hover:bg-[var(--bg-subtle)] text-xs font-medium text-[var(--text-primary)] cursor-pointer"
          >
            <Crosshair className="w-3.5 h-3.5" />
            <span>Centrar</span>
          </button>
          <button
            type="button"
            onClick={() => onToggleRuta(predio.id_predio)}
            className={`btn-tactile flex-1 flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-md border text-xs font-medium cursor-pointer ${
              estaEnRuta
                ? "bg-[var(--accent-soft)] border-[var(--accent-primary)] text-[var(--accent-primary)]"
                : "border-[var(--border-subtle)] hover:bg-[var(--bg-subtle)] text-[var(--text-primary)]"
            }`}
          >
            {estaEnRuta ? <CheckSquare className="w-3.5 h-3.5" /> : <PlusSquare className="w-3.5 h-3.5" />}
            <span>{estaEnRuta ? "En Ruta" : "A Ruta"}</span>
          </button>
          <button
            type="button"
            onClick={() => onDescargarFichaPdf(predio.id_predio)}
            className="btn-tactile flex items-center justify-center gap-1.5 px-3 py-2 rounded-md bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white text-xs font-medium cursor-pointer"
          >
            <FileDown className="w-3.5 h-3.5" />
            <span>PDF</span>
          </button>
        </div>
      )}
    </aside>
  );
}
