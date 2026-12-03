import type {
  CapaNombre,
  DetallePredioResponse,
  FiltrosState,
  GenericFeatureCollection,
  PrediosResponse,
  ResumenSSTD,
  RutaRequest,
  SugerenciasResponse,
} from "../types/sstd";

interface ApiErrorBody {
  error?: {
    code?: string;
    message?: string;
  };
}

async function fetchJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, { signal });
  if (!response.ok) {
    let mensaje = `Error HTTP ${response.status} al consultar ${url}`;
    try {
      const body = (await response.json()) as ApiErrorBody;
      if (body.error?.message) {
        mensaje = body.error.message;
      }
    } catch {
      // Respuesta no JSON
    }
    throw new Error(mensaje);
  }
  return (await response.json()) as T;
}

export function fetchResumenSSTD(signal?: AbortSignal): Promise<ResumenSSTD> {
  return fetchJson<ResumenSSTD>("/api/resumen", signal);
}

export function fetchCapaContextual(
  nombre: CapaNombre,
  signal?: AbortSignal,
): Promise<GenericFeatureCollection> {
  return fetchJson<GenericFeatureCollection>(`/api/capas/${nombre}`, signal);
}

export function fetchSugerencias(
  q: string,
  signal?: AbortSignal,
): Promise<SugerenciasResponse> {
  const params = new URLSearchParams({ q: q.trim(), limit: "10" });
  return fetchJson<SugerenciasResponse>(`/api/sugerencias?${params.toString()}`, signal);
}

export function fetchPredios(
  filtros: FiltrosState,
  signal?: AbortSignal,
): Promise<PrediosResponse> {
  const params = new URLSearchParams();
  params.set("min_prob", filtros.min_prob.toFixed(2));
  params.set("max_prob", filtros.max_prob.toFixed(2));
  params.set("min_pendiente", String(filtros.min_pendiente));
  if (filtros.max_pendiente !== null) {
    params.set("max_pendiente", String(filtros.max_pendiente));
  }
  if (filtros.min_dist_agua !== null) {
    params.set("min_dist_agua", String(filtros.min_dist_agua));
  }
  if (filtros.max_dist_agua !== null) {
    params.set("max_dist_agua", String(filtros.max_dist_agua));
  }
  if (filtros.max_dist_calle !== null) {
    params.set("max_dist_calle", String(filtros.max_dist_calle));
  }
  if (filtros.min_dist_comisaria !== null) {
    params.set("min_dist_comisaria", String(filtros.min_dist_comisaria));
  }
  if (filtros.max_dist_comisaria !== null) {
    params.set("max_dist_comisaria", String(filtros.max_dist_comisaria));
  }
  if (filtros.min_pob !== null) {
    params.set("min_pob", String(filtros.min_pob));
  }
  if (filtros.max_pob !== null) {
    params.set("max_pob", String(filtros.max_pob));
  }
  if (filtros.sector) {
    params.set("sector", filtros.sector);
  }
  if (filtros.q.trim()) {
    params.set("q", filtros.q.trim());
  }
  params.set("include_geometry", "true");
  params.set("limit", "4000");

  return fetchJson<PrediosResponse>(`/api/predios?${params.toString()}`, signal);
}

export function fetchDetallePredio(
  predioId: string,
  signal?: AbortSignal,
): Promise<DetallePredioResponse> {
  return fetchJson<DetallePredioResponse>(
    `/api/predios/${encodeURIComponent(predioId)}`,
    signal,
  );
}

export async function exportarRutaFiscalizacion(req: RutaRequest): Promise<string> {
  const response = await fetch("/api/reportes/ruta-fiscalizacion", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(req),
  });

  if (!response.ok) {
    let mensaje = `No se pudo generar el reporte (${response.status}).`;
    try {
      const body = (await response.json()) as ApiErrorBody;
      if (body.error?.message) {
        mensaje = body.error.message;
      }
    } catch {
      // Sin cuerpo JSON
    }
    throw new Error(mensaje);
  }

  const blob = await response.blob();
  const disposition = response.headers.get("Content-Disposition") ?? "";
  const match = disposition.match(/filename="?([^"]+)"?/i);
  const filename =
    match?.[1] ?? `ruta_fiscalizacion_sjl.${req.formato === "pdf" ? "pdf" : "csv"}`;

  const url = window.URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.URL.revokeObjectURL(url);
  return filename;
}
