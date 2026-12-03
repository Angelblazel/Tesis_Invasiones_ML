"""
exportar_sstd.py
----------------
Puente Geoespacial y de Explicabilidad Local (Fase 2) para el SSTD Web de SJL.
Cruza los resultados vigentes de modelado_predictivo.py (sin Data Leakage)
con los polígonos catastrales de San Juan de Lurigancho (EPSG:32718 -> EPSG:4326),
calcula explicabilidad local frente a las estadísticas distritales y exporta:
  - outputs/sstd/predios_sjl_sstd.geojson
  - outputs/sstd/metricas_sstd.json
  - outputs/sstd/capas_contexto/{cenepred_peligros,comisarias,colegios,sectores_sjl}.geojson
"""

import json
import os
import sys
import warnings

warnings.filterwarnings("ignore")

import geopandas as gpd
import joblib
import numpy as np
import pandas as pd

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RUTA_DATASET = os.path.join(BASE_DIR, "data", "processed", "Dataset_ML_Invasiones_SJL_Features.csv")
RUTA_PRIORIZACION = os.path.join(BASE_DIR, "outputs", "priorizacion_territorial_sjl.csv")
RUTA_MODELO = os.path.join(BASE_DIR, "models", "modelo_ganador.joblib")
RUTA_BEST_PARAMS = os.path.join(BASE_DIR, "models", "best_params.json")
RUTA_FEATURES = os.path.join(BASE_DIR, "models", "features_modelo.json")
RUTA_METRICAS_COMP = os.path.join(BASE_DIR, "outputs", "metricas_comparativas_modelos.csv")
RUTA_BARRIDO = os.path.join(BASE_DIR, "outputs", "barrido_umbrales_sjl.csv")
RUTA_SPATIAL_CV = os.path.join(BASE_DIR, "outputs", "metricas_spatial_cv.csv")

SHP_PREDIOS = os.path.join(
    BASE_DIR, "data", "raw", "predios", "san_juan_de_lurigancho",
    "SAN_JUAN_DE_LURIGANCHO_LM_geogpsperu_SuyoPomalia.shp",
)
SHP_CENEPRED = os.path.join(BASE_DIR, "data", "raw", "cenepred", "points.shp")
SHP_COMISARIAS = os.path.join(BASE_DIR, "data", "raw", "comisarias", "comisarias_fuente_cenepred.shp")
SHP_COLEGIOS = os.path.join(BASE_DIR, "data", "raw", "minedu", "IE_P.shp")

DIR_SSTD = os.path.join(BASE_DIR, "outputs", "sstd")
DIR_CAPAS = os.path.join(DIR_SSTD, "capas_contexto")
os.makedirs(DIR_CAPAS, exist_ok=True)

UMBRAL_EXPORT_MIN = 0.50
UMBRAL_CRITICO = 0.70
SECTORES_ORDEN = ["Sur", "Centro-Sur", "Centro", "Centro-Norte", "Norte"]

XAI_META = {
    "PENDIENTE_MEDIA": {
        "etiqueta": "Pendiente elevada del terreno",
        "texto_factor": "pendiente elevada del terreno",
        "unidad": "°",
        "es_predictor_ml": False,
        "direccion_riesgo": "alto",
    },
    "DIST_HUAICO": {
        "etiqueta": "Proximidad a peligro CENEPRED",
        "texto_factor": "proximidad a peligro CENEPRED",
        "unidad": "m",
        "es_predictor_ml": True,
        "direccion_riesgo": "bajo",
    },
    "DIST_TUBERIA_AGUA": {
        "etiqueta": "Cercanía a red hídrica SEDAPAL",
        "texto_factor": "cercanía a red hídrica SEDAPAL",
        "unidad": "m",
        "es_predictor_ml": True,
        "direccion_riesgo": "bajo",
    },
    "DIST_CALLE": {
        "etiqueta": "Cercanía a red vial OSM",
        "texto_factor": "cercanía a red vial OSM",
        "unidad": "m",
        "es_predictor_ml": True,
        "direccion_riesgo": "bajo",
    },
    "DIST_COLEGIO": {
        "etiqueta": "Cercanía a colegio MINEDU",
        "texto_factor": "cercanía a colegio MINEDU",
        "unidad": "m",
        "es_predictor_ml": True,
        "direccion_riesgo": "bajo",
    },
    "DIST_COMISARIA": {
        "etiqueta": "Lejanía a comisaría PNP",
        "texto_factor": "lejanía a comisaría PNP",
        "unidad": "m",
        "es_predictor_ml": True,
        "direccion_riesgo": "alto",
    },
    "T_TOTAL": {
        "etiqueta": "Alta densidad demográfica INEI",
        "texto_factor": "alta densidad demográfica INEI",
        "unidad": " hab.",
        "es_predictor_ml": True,
        "direccion_riesgo": "alto",
    },
}
XAI_VARS = list(XAI_META.keys())

FEATURE_LABELS = {
    "DIST_HUAICO": "Distancia a peligro geológico CENEPRED",
    "DIST_CALLE": "Distancia a red vial OSM",
    "DIST_COLEGIO": "Distancia a local escolar MINEDU",
    "DIST_COMISARIA": "Distancia a comisaría PNP",
    "DIST_TUBERIA_AGUA": "Distancia a red hídrica SEDAPAL",
    "shape_Area": "Área catastral del predio (m²)",
    "shape_leng": "Perímetro catastral del predio (m)",
    "T_TOTAL": "Población total de manzana (INEI)",
}


def ok(msg): print(f"  [OK] {msg}", flush=True)
def info(msg): print(f"  [INFO] {msg}", flush=True)
def warn(msg): print(f"  [WARN] {msg}", flush=True)


def _normalizar_id(serie):
    return pd.to_numeric(serie, errors="coerce").round().astype("Int64").astype(str)


def _round_coords(coords, ndigits=6):
    if isinstance(coords, (list, tuple)):
        if coords and isinstance(coords[0], (int, float)):
            return [round(float(c), ndigits) for c in coords[:2]]
        return [_round_coords(c, ndigits) for c in coords]
    return coords


def _gdf_to_compact_geojson(gdf, ruta_salida, ndigits=6):
    data = json.loads(gdf.to_json())
    for feat in data.get("features", []):
        geom = feat.get("geometry")
        if geom and "coordinates" in geom:
            geom["coordinates"] = _round_coords(geom["coordinates"], ndigits)
    with open(ruta_salida, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    size_kb = os.path.getsize(ruta_salida) / 1024.0
    ok(f"Exportado {os.path.basename(ruta_salida)} ({len(data['features'])} features | {size_kb:.1f} KB)")
    return len(data["features"]), size_kb


def cargar_y_cruzar_tablas():
    info("Cargando dataset procesado y tabla de priorización vigente...")
    for path in [RUTA_DATASET, RUTA_PRIORIZACION, RUTA_MODELO, RUTA_BEST_PARAMS, RUTA_FEATURES]:
        if not os.path.exists(path):
            raise FileNotFoundError(f"Artefacto requerido no encontrado: {path}")

    cols_ds = [
        "Mz", "nom_local", "RIESGO_ALTO", "DIST_HUAICO", "shape_Area",
        "T_TOTAL", "T_HOMBRES", "T_MUJERES",
    ]
    df_ds = pd.read_csv(RUTA_DATASET, usecols=cols_ds)
    df_ds["id_predio"] = _normalizar_id(df_ds["Mz"])
    df_ds = df_ds.drop(columns=["Mz"]).drop_duplicates(subset=["id_predio"])

    df_pr = pd.read_csv(RUTA_PRIORIZACION)
    df_pr["id_predio"] = _normalizar_id(df_pr["Mz"])
    df_pr = df_pr.drop_duplicates(subset=["id_predio"])

    df = df_pr.merge(df_ds, on="id_predio", how="inner")
    if len(df) != len(df_pr):
        warn(f"Diferencia en cruce tabular: {len(df)} de {len(df_pr)} filas")

    df["nom_local"] = df["nom_local"].fillna("Sin denominación catastral").astype(str).str.strip()
    df["sector"] = pd.qcut(df["Latitud"], q=5, labels=SECTORES_ORDEN).astype(str)
    ok(f"Tabla unificada: {len(df)} predios | p>=0.50: {(df['PROB_RIESGO']>=0.50).sum()} | p>=0.70: {(df['PROB_RIESGO']>=0.70).sum()}")
    return df


def calcular_estadisticas_y_xai(df):
    info("Calculando estadísticas distritales y explicabilidad local (XAI)...")
    stats_dist = {}

    for col in XAI_VARS:
        serie = df[col].astype(float)
        meta = XAI_META[col]
        stats_dist[col] = {
            "etiqueta": meta["etiqueta"],
            "unidad": meta["unidad"],
            "es_predictor_ml": meta["es_predictor_ml"],
            "direccion_riesgo": meta["direccion_riesgo"],
            "mediana": round(float(serie.median()), 4),
            "media": round(float(serie.mean()), 4),
            "std": round(float(serie.std(ddof=1)), 4),
            "p25": round(float(serie.quantile(0.25)), 4),
            "p75": round(float(serie.quantile(0.75)), 4),
        }

    df_crit = df[df["PROB_RIESGO"] >= UMBRAL_EXPORT_MIN].copy().reset_index(drop=True)

    # Cálculo vectorizado de z-scores orientados al riesgo con dirección de dominio coherente
    z_cols = []
    for col in XAI_VARS:
        st = stats_dist[col]
        sign = 1.0 if st["direccion_riesgo"] == "alto" else -1.0
        denom = max(st["std"], 1e-6)
        z_cols.append(sign * (df_crit[col].to_numpy(dtype=float) - st["mediana"]) / denom)

    z_mat = np.column_stack(z_cols)
    vals_mat = df_crit[XAI_VARS].to_numpy(dtype=float)

    factores = []
    explicaciones = []
    for i in range(len(df_crit)):
        orden_row = np.argsort(-z_mat[i])
        agravantes = [int(idx) for idx in orden_row if z_mat[i, idx] > 0.0]

        if len(agravantes) >= 2:
            i1, i2 = agravantes[0], agravantes[1]
            c1, c2 = XAI_VARS[i1], XAI_VARS[i2]
            m1, m2 = XAI_META[c1], XAI_META[c2]
            s1, s2 = stats_dist[c1], stats_dist[c2]
            v1, v2 = vals_mat[i, i1], vals_mat[i, i2]
            rel1 = "sobre mediana" if s1["direccion_riesgo"] == "alto" else "bajo mediana"
            rel2 = "sobre mediana" if s2["direccion_riesgo"] == "alto" else "bajo mediana"
            factores.append(m1["etiqueta"])
            explicaciones.append(
                f"Impulsado por {m1['texto_factor']} ({v1:.1f}{m1['unidad']}, {rel1} {s1['mediana']:.1f}{m1['unidad']}) "
                f"y {m2['texto_factor']} ({v2:.1f}{m2['unidad']}, {rel2} {s2['mediana']:.1f}{m2['unidad']})."
            )
        elif len(agravantes) == 1:
            i1 = agravantes[0]
            c1 = XAI_VARS[i1]
            m1, s1 = XAI_META[c1], stats_dist[c1]
            v1 = vals_mat[i, i1]
            rel1 = "sobre mediana" if s1["direccion_riesgo"] == "alto" else "bajo mediana"
            factores.append(m1["etiqueta"])
            explicaciones.append(
                f"Impulsado por {m1['texto_factor']} ({v1:.1f}{m1['unidad']}, {rel1} {s1['mediana']:.1f}{m1['unidad']})."
            )
        else:
            factores.append("Patrón multifactorial urbano")
            explicaciones.append(
                "Combinación multifactorial de entorno urbano y cercanía a infraestructura respecto al perfil distrital."
            )

    df_crit["factor_principal"] = factores
    df_crit["explicacion_local"] = explicaciones
    ok(f"Explicabilidad local generada para {len(df_crit)} predios (p >= {UMBRAL_EXPORT_MIN:.2f}).")
    return stats_dist, df_crit


def exportar_geojson_predios(df_all, df_crit):
    info("Cargando shapefile catastral de SJL (EPSG:32718)...")
    predios_shp = gpd.read_file(SHP_PREDIOS)
    if predios_shp.crs is None:
        predios_shp = predios_shp.set_crs(epsg=32718)
    else:
        predios_shp = predios_shp.to_crs(epsg=32718)

    predios_shp["id_predio"] = _normalizar_id(predios_shp["objectid"])
    predios_shp = predios_shp.drop_duplicates(subset=["id_predio"])
    predios_shp = predios_shp[predios_shp.geometry.notna() & ~predios_shp.geometry.is_empty].copy()

    # Filtrar a los 3,104 predios críticos para el GeoJSON interactivo
    ids_crit = set(df_crit["id_predio"])
    gdf_crit = predios_shp[predios_shp["id_predio"].isin(ids_crit)][["id_predio", "geometry"]].copy()

    cobertura = len(gdf_crit) / max(len(df_crit), 1)
    ok(f"Cruce geométrico: {len(gdf_crit)} de {len(df_crit)} predios críticos ({cobertura:.2%}).")
    if cobertura < 0.99:
        raise RuntimeError(f"Cobertura geométrica insuficiente: {cobertura:.2%}")

    centroides_utm = gdf_crit.geometry.centroid
    gdf_crit["utm_este"] = centroides_utm.x.round(2)
    gdf_crit["utm_norte"] = centroides_utm.y.round(2)
    gdf_crit["geometry"] = gdf_crit.geometry.simplify(1.0, preserve_topology=True)
    gdf_crit = gdf_crit.to_crs(epsg=4326)

    gdf_out = gdf_crit.merge(df_crit, on="id_predio", how="inner")
    gdf_out["nivel_riesgo"] = np.where(gdf_out["PROB_RIESGO"] >= UMBRAL_CRITICO, "Critico", "Preventivo")

    # Normalizar nombres y precisión numérica de propiedades
    gdf_export = gpd.GeoDataFrame(
        {
            "id_predio": gdf_out["id_predio"].astype(str),
            "nom_local": gdf_out["nom_local"].astype(str),
            "sector": gdf_out["sector"].astype(str),
            "prob_riesgo": gdf_out["PROB_RIESGO"].round(4),
            "nivel_riesgo": gdf_out["nivel_riesgo"].astype(str),
            "ranking_criticidad": gdf_out["RANKING_CRITICIDAD"].astype(int),
            "pendiente_media": gdf_out["PENDIENTE_MEDIA"].round(2),
            "dist_huaico": gdf_out["DIST_HUAICO"].round(2),
            "dist_tuberia_agua": gdf_out["DIST_TUBERIA_AGUA"].round(2),
            "dist_calle": gdf_out["DIST_CALLE"].round(2),
            "dist_colegio": gdf_out["DIST_COLEGIO"].round(2),
            "dist_comisaria": gdf_out["DIST_COMISARIA"].round(2),
            "area_m2": gdf_out["shape_Area"].round(2),
            "t_total": gdf_out["T_TOTAL"].round(0).astype(int),
            "t_hombres": gdf_out["T_HOMBRES"].round(0).astype(int),
            "t_mujeres": gdf_out["T_MUJERES"].round(0).astype(int),
            "latitud": gdf_out["Latitud"].round(6),
            "longitud": gdf_out["Longitud"].round(6),
            "utm_este": gdf_out["utm_este"].astype(float),
            "utm_norte": gdf_out["utm_norte"].astype(float),
            "factor_principal": gdf_out["factor_principal"].astype(str),
            "explicacion_local": gdf_out["explicacion_local"].astype(str),
            "riesgo_real_ref": gdf_out["RIESGO_ALTO"].astype(int),
        },
        geometry=gdf_out.geometry,
        crs="EPSG:4326",
    ).sort_values(by=["prob_riesgo", "pendiente_media"], ascending=[False, False]).reset_index(drop=True)
    gdf_export["ranking_criticidad"] = np.arange(1, len(gdf_export) + 1)

    ruta_geojson = os.path.join(DIR_SSTD, "predios_sjl_sstd.geojson")
    _gdf_to_compact_geojson(gdf_export, ruta_geojson, ndigits=6)

    # Preparar polígono del distrito (excluyendo asentamientos informales como en artefacto_tesis.py)
    # y geometría por macrosector usando solo los predios presentes en df_all (71,704)
    predios_disponibles = predios_shp.merge(df_all[["id_predio", "sector"]], on="id_predio", how="inner")
    return predios_disponibles


def exportar_capas_contexto(predios_disponibles, df_all):
    info("Exportando capas contextuales ligeras en GeoJSON (EPSG:4326)...")

    limite_geom = predios_disponibles.geometry.union_all()
    limite_sjl = gpd.GeoDataFrame(geometry=[limite_geom], crs="EPSG:32718")

    # 1. Puntos de Peligro CENEPRED
    if os.path.exists(SHP_CENEPRED):
        cen = gpd.read_file(SHP_CENEPRED)
        cen = cen.loc[:, ~cen.columns.duplicated()].copy()
        cen = gpd.clip(cen.to_crs(epsg=32718), limite_sjl).to_crs(epsg=4326)
        cols_cen = [c for c in ["objectid", "tipo_pel", "peligro_", "paraje", "zona"] if c in cen.columns]
        cen = cen[cols_cen + ["geometry"]].copy()
        for c in cols_cen:
            cen[c] = cen[c].fillna("N/D").astype(str)
        _gdf_to_compact_geojson(cen, os.path.join(DIR_CAPAS, "cenepred_peligros.geojson"), ndigits=6)

    # 2. Comisarías
    if os.path.exists(SHP_COMISARIAS):
        com = gpd.read_file(SHP_COMISARIAS)
        com = com.loc[:, ~com.columns.duplicated()].copy()
        com = gpd.clip(com.to_crs(epsg=32718), limite_sjl).to_crs(epsg=4326)
        cols_com = [c for c in ["objectid", "nombre", "direccion", "estado"] if c in com.columns]
        com = com[cols_com + ["geometry"]].copy()
        for c in cols_com:
            com[c] = com[c].fillna("N/D").astype(str)
        _gdf_to_compact_geojson(com, os.path.join(DIR_CAPAS, "comisarias.geojson"), ndigits=6)

    # 3. Colegios MINEDU
    if os.path.exists(SHP_COLEGIOS):
        col = gpd.read_file(SHP_COLEGIOS)
        col = col.loc[:, ~col.columns.duplicated()].copy()
        col = gpd.clip(col.to_crs(epsg=32718), limite_sjl).to_crs(epsg=4326)
        cols_col = [c for c in ["CODLOCAL", "CEN_EDU_L", "NOMCPSIG"] if c in col.columns]
        col = col[cols_col + ["geometry"]].copy()
        for c in cols_col:
            col[c] = col[c].fillna("N/D").astype(str)
        _gdf_to_compact_geojson(col, os.path.join(DIR_CAPAS, "colegios.geojson"), ndigits=6)

    # 4. Macrosectores latitudinales SJL
    sector_rows = []
    for sec in SECTORES_ORDEN:
        sub_geom = predios_disponibles[predios_disponibles["sector"] == sec]
        hull_geom = sub_geom.geometry.union_all().convex_hull.simplify(25.0, preserve_topology=True)
        sub_tab = df_all[df_all["sector"] == sec]
        sector_rows.append({
            "sector": sec,
            "predios_totales": int(len(sub_tab)),
            "predios_p50": int((sub_tab["PROB_RIESGO"] >= 0.50).sum()),
            "predios_p70": int((sub_tab["PROB_RIESGO"] >= 0.70).sum()),
            "geometry": hull_geom,
        })
    gdf_sectores = gpd.GeoDataFrame(sector_rows, crs="EPSG:32718").to_crs(epsg=4326)
    _gdf_to_compact_geojson(gdf_sectores, os.path.join(DIR_CAPAS, "sectores_sjl.geojson"), ndigits=5)


def exportar_metricas_sstd(df_all, stats_dist):
    info("Construyendo outputs/sstd/metricas_sstd.json...")
    with open(RUTA_BEST_PARAMS, "r", encoding="utf-8") as f:
        best_params = json.load(f)
    with open(RUTA_FEATURES, "r", encoding="utf-8") as f:
        features_meta = json.load(f)

    modelo = joblib.load(RUTA_MODELO)
    clf = modelo.named_steps["clf"] if hasattr(modelo, "named_steps") else modelo
    importancias = [
        {
            "feature": feat,
            "etiqueta": FEATURE_LABELS.get(feat, feat),
            "importancia": round(float(imp), 6),
            "porcentaje": round(float(imp) * 100.0, 2),
        }
        for feat, imp in zip(features_meta["features"], clf.feature_importances_)
    ]
    importancias.sort(key=lambda x: x["importancia"], reverse=True)

    df_comp = pd.read_csv(RUTA_METRICAS_COMP)
    df_barrido = pd.read_csv(RUTA_BARRIDO)
    df_spatial = pd.read_csv(RUTA_SPATIAL_CV)

    # Enriquecer barrido del ganador con el conteo real de predios priorizados sobre los 71,704 predios
    df_barrido_gan = df_barrido[df_barrido["Es_Ganador"] == True].copy()
    probs_sjl = df_all["PROB_RIESGO"].to_numpy(dtype=float)
    df_barrido_gan["predios_priorizados_sjl"] = [
        int((probs_sjl >= float(u)).sum()) for u in df_barrido_gan["Umbral"]
    ]

    resumen_sectores = []
    for sec in SECTORES_ORDEN:
        sub = df_all[df_all["sector"] == sec]
        resumen_sectores.append({
            "sector": sec,
            "predios_totales": int(len(sub)),
            "predios_p50": int((sub["PROB_RIESGO"] >= 0.50).sum()),
            "predios_p70": int((sub["PROB_RIESGO"] >= 0.70).sum()),
            "pendiente_media_prom": round(float(sub["PENDIENTE_MEDIA"].mean()), 2),
            "prob_media": round(float(sub["PROB_RIESGO"].mean()), 4),
        })

    payload = {
        "metadatos": {
            "distrito": "San Juan de Lurigancho (SJL)",
            "epsg_origen": "EPSG:32718",
            "epsg_web": "EPSG:4326",
            "total_predios": int(len(df_all)),
            "total_positivos_target": int(df_all["RIESGO_ALTO"].sum()),
            "predios_exportados_sstd": int((df_all["PROB_RIESGO"] >= UMBRAL_EXPORT_MIN).sum()),
            "predios_criticos_p70": int((df_all["PROB_RIESGO"] >= UMBRAL_CRITICO).sum()),
            "modelo_ganador": best_params["modelo_ganador"],
            "umbral_operativo": UMBRAL_CRITICO,
            "features_modelo": features_meta["features"],
            "nota_leakage": "PENDIENTE_MEDIA se excluye de X para cero Data Leakage; se usa como filtro territorial y atributo XAI.",
        },
        "estadisticas_distritales": stats_dist,
        "importancia_global": importancias,
        "hiperparametros_ganador": best_params["mejores_hiperparametros_ganador"],
        "metricas_ganador_test_070": best_params["metricas_ganador_test_070"],
        "metricas_modelos": df_comp.to_dict(orient="records"),
        "barrido_umbrales": {
            "todos_modelos": df_barrido.to_dict(orient="records"),
            "barrido_ganador": df_barrido_gan.to_dict(orient="records"),
        },
        "spatial_block_cv": df_spatial.to_dict(orient="records"),
        "resumen_sectores": resumen_sectores,
    }

    ruta_json = os.path.join(DIR_SSTD, "metricas_sstd.json")
    with open(ruta_json, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)
    size_kb = os.path.getsize(ruta_json) / 1024.0
    ok(f"Exportado metricas_sstd.json ({size_kb:.1f} KB)")


def main():
    print("\n" + "=" * 72, flush=True)
    print("  EXPORTACIÓN GEOESPACIAL SSTD — PUENTE DE DATOS Y XAI LOCAL (SJL)", flush=True)
    print("=" * 72, flush=True)

    df_all = cargar_y_cruzar_tablas()
    stats_dist, df_crit = calcular_estadisticas_y_xai(df_all)
    predios_disponibles = exportar_geojson_predios(df_all, df_crit)
    exportar_capas_contexto(predios_disponibles, df_all)
    exportar_metricas_sstd(df_all, stats_dist)

    print("\n" + "=" * 72, flush=True)
    print("  EXPORTACIÓN SSTD COMPLETADA EXITOSAMENTE", flush=True)
    print("=" * 72 + "\n", flush=True)


if __name__ == "__main__":
    main()
