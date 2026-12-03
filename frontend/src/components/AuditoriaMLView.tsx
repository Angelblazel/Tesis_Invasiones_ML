import { Info } from "lucide-react";
import type { ResumenSSTD } from "../types/sstd";

interface AuditoriaMLViewProps {
  resumen: ResumenSSTD | null;
  loading: boolean;
}

export function AuditoriaMLView({ resumen, loading }: AuditoriaMLViewProps) {
  if (loading || !resumen) {
    return (
      <div className="flex-1 p-6 overflow-y-auto bg-[var(--bg-canvas)] space-y-4 animate-pulse">
        <div className="h-24 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)]" />
        <div className="h-64 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)]" />
      </div>
    );
  }

  const {
    metadatos,
    importancia_global,
    metricas_modelos,
    barrido_umbrales,
    spatial_block_cv,
    resumen_sectores,
  } = resumen;

  const maxImp = Math.max(...importancia_global.map((i) => i.porcentaje), 1);
  const barrido = barrido_umbrales.barrido_ganador;

  const minU = barrido.length > 0 ? barrido[0].Umbral : 0.5;
  const maxU = barrido.length > 0 ? barrido[barrido.length - 1].Umbral : 0.95;
  const spanU = Math.max(0.1, maxU - minU);

  const W = 540;
  const H = 210;
  const PAD_L = 38;
  const PAD_R = 16;
  const PAD_T = 16;
  const PAD_B = 28;
  const plotW = W - PAD_L - PAD_R;
  const plotH = H - PAD_T - PAD_B;

  const xPos = (u: number) => PAD_L + ((u - minU) / spanU) * plotW;
  const yPos = (val: number) => PAD_T + (1 - Math.max(0, Math.min(1, val))) * plotH;

  const buildPath = (key: "Precision" | "Recall" | "F1-Score" | "Kappa") =>
    barrido
      .map((row, idx) => `${idx === 0 ? "M" : "L"}${xPos(row.Umbral).toFixed(1)},${yPos(row[key]).toFixed(1)}`)
      .join(" ");

  const modelosUnicos = Array.from(new Set(spatial_block_cv.map((r) => r.Modelo)));
  const contrasteSpatial = modelosUnicos.flatMap((modelo) =>
    [0.5, 0.7].map((umbral) => {
      const rnd = spatial_block_cv.find(
        (r) =>
          r.Modelo === modelo &&
          r.Esquema_CV === "Random_Stratified_CV_5Fold" &&
          Math.abs(r.Umbral - umbral) < 0.001,
      );
      const spa = spatial_block_cv.find(
        (r) =>
          r.Modelo === modelo &&
          r.Esquema_CV === "Spatial_Block_CV_5Fold" &&
          Math.abs(r.Umbral - umbral) < 0.001,
      );
      return { modelo, umbral, rnd, spa };
    }),
  );

  return (
    <div className="flex-1 overflow-y-auto bg-[var(--bg-canvas)] p-5 space-y-5">
      {/* Banner metodológico conceptual para defensa de tesis */}
      <div className="rounded-lg border border-blue-400/30 bg-[var(--accent-soft)] px-4 py-3.5 flex items-start gap-3">
        <Info className="w-4 h-4 text-[var(--accent-primary)] shrink-0 mt-0.5" />
        <div className="text-xs text-[var(--text-primary)] leading-relaxed space-y-1">
          <p className="font-semibold">
            Diseño Experimental Sin Fuga de Datos y Validación Espacial ({metadatos.modelo_ganador})
          </p>
          <p className="text-[var(--text-secondary)]">
            Para evitar circularidad analítica (<em>target leakage</em>), la pendiente física empleada en la
            etiquetación de susceptibilidad crítica se excluye de las variables predictoras del modelo y
            se reserva como criterio territorial de filtrado e interpretabilidad local. El modelo aprende
            exclusivamente de{" "}
            <span className="tabular-nums font-medium text-[var(--text-primary)]">
              {importancia_global.length} variables de accesibilidad urbana, servicios básicos, morfología catastral y presión demográfica
            </span>{" "}
            sobre los{" "}
            <span className="tabular-nums font-medium text-[var(--text-primary)]">
              {metadatos.total_predios.toLocaleString("es-PE")}
            </span>{" "}
            predios en proyección métrica UTM Zona 18S. El sobremuestreo sintético SMOTE se restringe al
            subconjunto de entrenamiento dentro de cada partición cruzada (80/20 estratificado y{" "}
            <em>Spatial Block Cross-Validation</em> en 5 bandas geográficas latitudinales) para auditar la
            generalización espacial real libre de memorización por vecindad.
          </p>
        </div>
      </div>

      {/* Fila superior: Importancia Global + Curva de Barrido */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          <h2 className="text-sm font-semibold text-[var(--text-primary)] mb-1">
            Importancia Global de Variables (Gini — Sin Leakage)
          </h2>
          <p className="text-xs text-[var(--text-secondary)] mb-4">
            Contribución relativa de los predictores urbanos, morfológicos y demográficos del modelo ganador.
          </p>
          <div className="space-y-2.5">
            {importancia_global.map((item) => (
              <div key={item.feature} className="space-y-1">
                <div className="flex justify-between text-xs gap-2">
                  <span className="text-[var(--text-primary)] font-medium truncate">
                    {item.etiqueta}{" "}
                    <span className="font-mono-tech text-[10px] text-[var(--text-muted)]">
                      ({item.feature})
                    </span>
                  </span>
                  <span className="font-mono-tech tabular-nums font-semibold text-[var(--text-primary)] shrink-0">
                    {item.porcentaje.toFixed(2)}%
                  </span>
                </div>
                <div className="h-2 rounded-full bg-[var(--bg-subtle)] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[var(--accent-primary)]"
                    style={{ width: `${(item.porcentaje / maxImp) * 100}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          <h2 className="text-sm font-semibold text-[var(--text-primary)] mb-1">
            Calibración de Umbral de Decisión (p = {minU.toFixed(2)} a {maxU.toFixed(2)})
          </h2>
          <p className="text-xs text-[var(--text-secondary)] mb-3">
            Comportamiento en conjunto de prueba independiente (n = 14,341) con punto operativo anclado en p ≥ 0.70.
          </p>
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="w-full h-auto"
            role="img"
            aria-label="Curva de calibración de umbrales"
          >
            {[0.2, 0.4, 0.6, 0.8, 1.0].map((v) => (
              <g key={v}>
                <line
                  x1={PAD_L}
                  y1={yPos(v)}
                  x2={W - PAD_R}
                  y2={yPos(v)}
                  stroke="currentColor"
                  strokeOpacity="0.14"
                  strokeDasharray="3 3"
                />
                <text
                  x={PAD_L - 6}
                  y={yPos(v) + 3}
                  textAnchor="end"
                  fontSize="10"
                  fill="currentColor"
                  opacity="0.65"
                  fontFamily="IBM Plex Mono, monospace"
                >
                  {(v * 100).toFixed(0)}%
                </text>
              </g>
            ))}

            {barrido.map((row) => (
              <text
                key={row.Umbral}
                x={xPos(row.Umbral)}
                y={H - 8}
                textAnchor="middle"
                fontSize="10"
                fill={Math.abs(row.Umbral - 0.7) < 0.001 ? "var(--risk-critical)" : "currentColor"}
                opacity={Math.abs(row.Umbral - 0.7) < 0.001 ? 1 : 0.65}
                fontWeight={Math.abs(row.Umbral - 0.7) < 0.001 ? "700" : "400"}
                fontFamily="IBM Plex Mono, monospace"
              >
                {row.Umbral.toFixed(2)}
              </text>
            ))}

            <line
              x1={xPos(0.7)}
              y1={PAD_T}
              x2={xPos(0.7)}
              y2={H - PAD_B}
              stroke="var(--risk-critical)"
              strokeWidth="1.5"
              strokeDasharray="4 3"
            />

            <path d={buildPath("Recall")} fill="none" stroke="#d97706" strokeWidth="2.2" />
            <path d={buildPath("F1-Score")} fill="none" stroke="var(--accent-primary)" strokeWidth="2.4" />
            <path d={buildPath("Kappa")} fill="none" stroke="var(--risk-stable)" strokeWidth="2" />
            <path d={buildPath("Precision")} fill="none" stroke="var(--text-primary)" strokeWidth="2.2" />

            {barrido.map((row) => (
              <g key={`pts-${row.Umbral}`}>
                <circle cx={xPos(row.Umbral)} cy={yPos(row["F1-Score"])} r="3" fill="var(--accent-primary)" />
                <circle cx={xPos(row.Umbral)} cy={yPos(row.Precision)} r="2.8" fill="var(--text-primary)" />
                <circle cx={xPos(row.Umbral)} cy={yPos(row.Recall)} r="2.8" fill="#d97706" />
              </g>
            ))}
          </svg>
          <div className="flex flex-wrap items-center justify-center gap-4 text-[11px] text-[var(--text-secondary)] mt-2">
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-0.5 bg-[var(--text-primary)]" /> Precision
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-0.5 bg-[#d97706]" /> Recall
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-0.5 bg-[var(--accent-primary)]" /> F1-Score
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-0.5 bg-[var(--risk-stable)]" /> Kappa
            </span>
          </div>
        </section>
      </div>

      {/* Tabla Comparativa de Modelos (Test Set) */}
      <section className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden">
        <div className="px-4 py-3 border-b border-[var(--border-subtle)]">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            Evaluación Comparativa en Test Set (Umbral 0.50 vs. 0.70)
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="bg-[var(--bg-subtle)] border-b border-[var(--border-subtle)] text-[11px] uppercase text-[var(--text-secondary)]">
              <tr>
                <th className="py-2.5 px-3">Modelo</th>
                <th className="py-2.5 px-3">Umbral</th>
                <th className="py-2.5 px-3">Precision</th>
                <th className="py-2.5 px-3">Recall</th>
                <th className="py-2.5 px-3">F1-Score</th>
                <th className="py-2.5 px-3">Kappa</th>
                <th className="py-2.5 px-3">ROC-AUC</th>
                <th className="py-2.5 px-3">FP</th>
                <th className="py-2.5 px-3">FN</th>
                <th className="py-2.5 px-3">TP</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)] tabular-nums font-mono-tech">
              {metricas_modelos.map((m) => {
                const esGanador =
                  m.Modelo === metadatos.modelo_ganador && Math.abs(m.Umbral - 0.7) < 0.001;
                return (
                  <tr
                    key={`${m.Modelo}-${m.Umbral}`}
                    className={esGanador ? "bg-[var(--accent-soft)] font-semibold" : ""}
                  >
                    <td className="py-2 px-3 font-sans text-[var(--text-primary)]">{m.Modelo}</td>
                    <td className="py-2 px-3">{m.Umbral.toFixed(2)}</td>
                    <td className="py-2 px-3">{(m.Precision * 100).toFixed(2)}%</td>
                    <td className="py-2 px-3">{(m.Recall * 100).toFixed(2)}%</td>
                    <td className="py-2 px-3">{(m["F1-Score"] * 100).toFixed(2)}%</td>
                    <td className="py-2 px-3">{m.Kappa.toFixed(4)}</td>
                    <td className="py-2 px-3">{m["ROC-AUC"].toFixed(4)}</td>
                    <td className="py-2 px-3">{m.FP}</td>
                    <td className="py-2 px-3">{m.FN}</td>
                    <td className="py-2 px-3">{m.TP}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Spatial Block CV vs Random CV + Macrosectores */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        <section className="xl:col-span-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden">
          <div className="px-4 py-3 border-b border-[var(--border-subtle)]">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Contraste Validación Aleatoria vs. Spatial Block CV (K=5 bloques latitudinales)
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-[var(--bg-subtle)] border-b border-[var(--border-subtle)] text-[11px] uppercase text-[var(--text-secondary)]">
                <tr>
                  <th className="py-2.5 px-3">Modelo</th>
                  <th className="py-2.5 px-3">Umbr.</th>
                  <th className="py-2.5 px-3">F1 Random CV</th>
                  <th className="py-2.5 px-3">F1 Spatial CV</th>
                  <th className="py-2.5 px-3">ΔF1 Espacial</th>
                  <th className="py-2.5 px-3">AUC Spatial</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)] tabular-nums font-mono-tech">
                {contrasteSpatial.map(({ modelo, umbral, rnd, spa }) => {
                  const delta = rnd && spa ? spa.F1_Mean - rnd.F1_Mean : 0;
                  return (
                    <tr key={`${modelo}-${umbral}`}>
                      <td className="py-2 px-3 font-sans text-[var(--text-primary)]">{modelo}</td>
                      <td className="py-2 px-3">{umbral.toFixed(2)}</td>
                      <td className="py-2 px-3">
                        {rnd ? `${rnd.F1_Mean.toFixed(3)} ± ${rnd.F1_Std.toFixed(3)}` : "—"}
                      </td>
                      <td className="py-2 px-3">
                        {spa ? `${spa.F1_Mean.toFixed(3)} ± ${spa.F1_Std.toFixed(3)}` : "—"}
                      </td>
                      <td
                        className={`py-2 px-3 font-semibold ${
                          delta < -0.1 ? "text-[var(--risk-critical)]" : "text-[var(--text-primary)]"
                        }`}
                      >
                        {delta >= 0 ? "+" : ""}
                        {delta.toFixed(4)}
                      </td>
                      <td className="py-2 px-3">{spa ? spa.ROC_AUC_Mean.toFixed(4) : "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        <section className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden">
          <div className="px-4 py-3 border-b border-[var(--border-subtle)]">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Distribución por Macrosector SJL
            </h2>
          </div>
          <table className="w-full text-left border-collapse text-xs">
            <thead className="bg-[var(--bg-subtle)] border-b border-[var(--border-subtle)] text-[11px] uppercase text-[var(--text-secondary)]">
              <tr>
                <th className="py-2.5 px-3">Sector</th>
                <th className="py-2.5 px-3">Total</th>
                <th className="py-2.5 px-3">p≥0.70</th>
                <th className="py-2.5 px-3">Pend. x̄</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)] tabular-nums font-mono-tech">
              {resumen_sectores.map((s) => (
                <tr key={s.sector}>
                  <td className="py-2 px-3 font-sans font-medium text-[var(--text-primary)]">
                    {s.sector}
                  </td>
                  <td className="py-2 px-3">{s.predios_totales.toLocaleString("es-PE")}</td>
                  <td className="py-2 px-3 text-[var(--risk-critical)] font-semibold">
                    {s.predios_p70.toLocaleString("es-PE")}
                  </td>
                  <td className="py-2 px-3">{s.pendiente_media_prom.toFixed(2)}°</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
    </div>
  );
}
