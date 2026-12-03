import {
  Activity,
  BarChart3,
  FileDown,
  ListOrdered,
  Map as MapIcon,
  Moon,
  ShieldAlert,
  Sun,
} from "lucide-react";
import type { ThemeMode, VistaActiva } from "../types/sstd";

interface TopBarProps {
  vistaActiva: VistaActiva;
  onChangeVista: (vista: VistaActiva) => void;
  totalUniverso: number;
  totalFiltrados: number;
  criticosGlobalesP70: number;
  seleccionadosCount: number;
  modeloGanador: string;
  f1Ganador: number;
  aucGanador: number;
  apiEstado: "loading" | "ok" | "error";
  theme: ThemeMode;
  onToggleTheme: () => void;
  onExportarRapido: () => void;
  exportando: boolean;
}

const TABS: Array<{ id: VistaActiva; label: string; icon: typeof MapIcon }> = [
  { id: "visor", label: "Visor Territorial", icon: MapIcon },
  { id: "priorizacion", label: "Priorización y Rutas", icon: ListOrdered },
  { id: "auditoria", label: "Auditoría ML & Spatial CV", icon: BarChart3 },
];

export function TopBar({
  vistaActiva,
  onChangeVista,
  totalUniverso,
  totalFiltrados,
  criticosGlobalesP70,
  seleccionadosCount,
  modeloGanador,
  f1Ganador,
  aucGanador,
  apiEstado,
  theme,
  onToggleTheme,
  onExportarRapido,
  exportando,
}: TopBarProps) {
  const estadoColor =
    apiEstado === "ok"
      ? "bg-[var(--risk-stable)]"
      : apiEstado === "loading"
        ? "bg-[var(--risk-warning)]"
        : "bg-[var(--risk-critical)]";

  const estadoTexto =
    apiEstado === "ok"
      ? "API Activa"
      : apiEstado === "loading"
        ? "Conectando..."
        : "API Sin Conexión";

  return (
    <header className="h-14 shrink-0 bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] px-4 flex items-center justify-between gap-3 z-30">
      <div className="flex items-center gap-3 min-w-0">
        <div className="w-8 h-8 rounded-md bg-[#0f172a] border border-slate-700 text-white flex items-center justify-center shrink-0">
          <ShieldAlert className="w-4 h-4" />
        </div>
        <div className="min-w-0">
          <h1 className="text-sm font-semibold tracking-tight text-[var(--text-primary)] truncate">
            SSTD Territorial SJL
          </h1>
          <p className="text-[11px] text-[var(--text-muted)] truncate">
            Predicción de Riesgo de Invasiones · FISI-UNMSM
          </p>
        </div>
      </div>

      <nav
        className="flex items-center gap-1 bg-[var(--bg-subtle)] p-1 rounded-lg border border-[var(--border-subtle)]"
        aria-label="Vistas del sistema"
      >
        {TABS.map(({ id, label, icon: Icon }) => {
          const activa = vistaActiva === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onChangeVista(id)}
              aria-current={activa ? "page" : undefined}
              className={`btn-tactile flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                activa
                  ? "bg-[var(--bg-surface)] text-[var(--accent-primary)] shadow-xs border border-[var(--border-subtle)]"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden md:inline">{label}</span>
            </button>
          );
        })}
      </nav>

      <div className="flex items-center gap-2.5 shrink-0">
        <div className="hidden xl:flex items-center gap-4 text-xs border-r border-[var(--border-subtle)] pr-3.5">
          <div className="flex flex-col items-end">
            <span className="text-[10px] text-[var(--text-muted)]">Universo Catastral</span>
            <span className="font-semibold tabular-nums text-[var(--text-primary)]">
              {totalUniverso.toLocaleString("es-PE")}
            </span>
          </div>
          <div className="flex flex-col items-end">
            <span className="text-[10px] text-[var(--text-muted)]">Filtro Actual</span>
            <span className="font-semibold tabular-nums text-[var(--accent-primary)]">
              {totalFiltrados.toLocaleString("es-PE")} lotes
            </span>
          </div>
          <div className="flex flex-col items-end">
            <span className="text-[10px] text-[var(--text-muted)]">Críticos SJL (p≥0.70)</span>
            <span className="font-semibold tabular-nums text-[var(--risk-critical)]">
              {criticosGlobalesP70.toLocaleString("es-PE")}
            </span>
          </div>
          <div className="flex flex-col items-end">
            <span className="text-[10px] text-[var(--text-muted)] truncate max-w-[165px]">
              {modeloGanador}
            </span>
            <span className="font-mono-tech text-[11px] font-medium tabular-nums text-[var(--text-secondary)]">
              F1 {(f1Ganador * 100).toFixed(1)}% · AUC {aucGanador.toFixed(3)}
            </span>
          </div>
        </div>

        <div
          className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[11px] text-[var(--text-secondary)]"
          title={estadoTexto}
        >
          <span className={`w-2 h-2 rounded-full ${estadoColor}`} />
          <Activity className="w-3 h-3 text-[var(--text-muted)]" />
          <span>{estadoTexto}</span>
        </div>

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={theme === "dark" ? "Cambiar a tema claro" : "Cambiar a tema oscuro"}
          title={theme === "dark" ? "Cambiar a tema claro" : "Cambiar a tema oscuro"}
          className="btn-tactile w-8 h-8 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-subtle)] hover:border-[var(--border-strong)] text-[var(--text-primary)] flex items-center justify-center cursor-pointer"
        >
          {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>

        <button
          type="button"
          onClick={onExportarRapido}
          disabled={exportando || (totalFiltrados === 0 && seleccionadosCount === 0)}
          className="btn-tactile flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-medium cursor-pointer"
        >
          <FileDown className="w-3.5 h-3.5" />
          <span>
            {exportando
              ? "Generando..."
              : seleccionadosCount > 0
                ? `Exportar Ruta (${seleccionadosCount})`
                : "Exportar Ruta"}
          </span>
        </button>
      </div>
    </header>
  );
}
