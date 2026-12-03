export type SectorNombre = "Sur" | "Centro-Sur" | "Centro" | "Centro-Norte" | "Norte";
export type CapaNombre = "cenepred" | "comisarias" | "colegios" | "sectores";
export type VistaActiva = "visor" | "priorizacion" | "auditoria";
export type ThemeMode = "light" | "dark";

export interface EstadisticaVariable {
  etiqueta: string;
  unidad: string;
  es_predictor_ml: boolean;
  direccion_riesgo: "alto" | "bajo";
  mediana: number;
  media: number;
  std: number;
  p25: number;
  p75: number;
}

export interface ImportanciaFeature {
  feature: string;
  etiqueta: string;
  importancia: number;
  porcentaje: number;
}

export interface MetricaModelo {
  Modelo: string;
  Umbral: number;
  Precision: number;
  Recall: number;
  "F1-Score": number;
  Kappa: number;
  "ROC-AUC": number;
  "PR-AUC": number;
  Accuracy: number;
  TN: number;
  FP: number;
  FN: number;
  TP: number;
}

export interface BarridoUmbralItem {
  Modelo: string;
  Es_Ganador: boolean;
  Umbral: number;
  TP: number;
  FP: number;
  FN: number;
  TN: number;
  Precision: number;
  Recall: number;
  "F1-Score": number;
  Kappa: number;
  Alertas_Positivas: number;
  predios_priorizados_sjl?: number;
}

export interface SpatialCvItem {
  Modelo: string;
  Esquema_CV: "Random_Stratified_CV_5Fold" | "Spatial_Block_CV_5Fold" | string;
  Umbral: number;
  Precision_Mean: number;
  Precision_Std: number;
  Recall_Mean: number;
  Recall_Std: number;
  F1_Mean: number;
  F1_Std: number;
  Kappa_Mean: number;
  Kappa_Std: number;
  ROC_AUC_Mean: number;
  ROC_AUC_Std: number;
  PR_AUC_Mean: number;
  PR_AUC_Std: number;
  TN_OOF: number;
  FP_OOF: number;
  FN_OOF: number;
  TP_OOF: number;
}

export interface SectorResumen {
  sector: SectorNombre;
  predios_totales: number;
  predios_p50: number;
  predios_p70: number;
  pendiente_media_prom: number;
  prob_media: number;
}

export interface ResumenSSTD {
  metadatos: {
    distrito: string;
    epsg_origen: string;
    epsg_web: string;
    total_predios: number;
    total_positivos_target: number;
    predios_exportados_sstd: number;
    predios_criticos_p70: number;
    modelo_ganador: string;
    umbral_operativo: number;
    features_modelo: string[];
    nota_leakage: string;
  };
  estadisticas_distritales: Record<string, EstadisticaVariable>;
  importancia_global: ImportanciaFeature[];
  hiperparametros_ganador: Record<string, string | number | null>;
  metricas_ganador_test_070: MetricaModelo;
  metricas_modelos: MetricaModelo[];
  barrido_umbrales: {
    todos_modelos: BarridoUmbralItem[];
    barrido_ganador: BarridoUmbralItem[];
  };
  spatial_block_cv: SpatialCvItem[];
  resumen_sectores: SectorResumen[];
}

export interface PredioProperties {
  id_predio: string;
  nom_local: string;
  sector: SectorNombre;
  prob_riesgo: number;
  nivel_riesgo: "Critico" | "Preventivo";
  ranking_criticidad: number;
  pendiente_media: number;
  dist_huaico?: number;
  dist_tuberia_agua: number;
  dist_calle: number;
  dist_colegio: number;
  dist_comisaria: number;
  area_m2?: number;
  t_total: number;
  t_hombres: number;
  t_mujeres: number;
  latitud: number;
  longitud: number;
  utm_este: number;
  utm_norte: number;
  factor_principal: string;
  explicacion_local: string;
  riesgo_real_ref: number;
}

export interface GeoJsonGeometry {
  type: "Polygon" | "MultiPolygon" | "Point" | "MultiPoint";
  coordinates: unknown;
}

export interface PredioFeature {
  type: "Feature";
  geometry: GeoJsonGeometry | null;
  properties: PredioProperties;
}

export interface PrediosResponse {
  total_filtrados: number;
  limit: number;
  offset: number;
  filtros_aplicados: Record<string, string | number | null>;
  stats_seleccion: {
    predios_criticos_p70: number;
    predios_preventivos: number;
    pendiente_media_prom: number;
  };
  type: "FeatureCollection";
  features: PredioFeature[];
}

export interface XaiVariable {
  variable: string;
  etiqueta: string;
  unidad: string;
  es_predictor_ml: boolean;
  direccion_riesgo: "alto" | "bajo";
  valor_predio: number;
  mediana_distrital: number;
  media_distrital: number;
  diferencia_pct_mediana: number;
  z_score_riesgo: number;
}

export interface DetallePredioResponse {
  predio: PredioProperties;
  geometry: GeoJsonGeometry | null;
  explicabilidad_local: XaiVariable[];
}

export interface FiltrosState {
  min_prob: number;
  max_prob: number;
  min_pendiente: number;
  max_pendiente: number | null;
  min_dist_agua: number | null;
  max_dist_agua: number | null;
  max_dist_calle: number | null;
  min_dist_comisaria: number | null;
  max_dist_comisaria: number | null;
  min_pob: number | null;
  max_pob: number | null;
  sector: SectorNombre | null;
  q: string;
}

export interface CapasVisibles {
  cenepred: boolean;
  comisarias: boolean;
  colegios: boolean;
  sectores: boolean;
}

export interface GenericFeatureCollection {
  type: "FeatureCollection";
  features: Array<{
    type: "Feature";
    geometry: GeoJsonGeometry;
    properties: Record<string, string | number | null>;
  }>;
}

export interface SugerenciaLocalidad {
  tipo: "localidad";
  nombre: string;
  sector: SectorNombre;
  total_predios: number;
  criticos_p70: number;
  lat: number;
  lng: number;
}

export interface SugerenciaPredio {
  tipo: "predio";
  id_predio: string;
  nom_local: string;
  sector: SectorNombre;
  prob_riesgo: number;
  pendiente_media: number;
  lat: number;
  lng: number;
}

export interface SugerenciasResponse {
  modo: "localidad" | "predio";
  sugerencias: Array<SugerenciaLocalidad | SugerenciaPredio>;
}

export interface RutaRequest {
  predio_ids?: string[];
  filtros?: {
    min_prob: number;
    max_prob?: number;
    min_pendiente: number;
    max_pendiente?: number | null;
    min_dist_agua?: number | null;
    max_dist_agua?: number | null;
    max_dist_calle?: number | null;
    min_dist_comisaria?: number | null;
    max_dist_comisaria?: number | null;
    min_pob?: number | null;
    max_pob?: number | null;
    sector?: SectorNombre | null;
    q?: string | null;
  };
  max_items: number;
  formato: "csv" | "pdf";
  cuadrilla: string;
}
