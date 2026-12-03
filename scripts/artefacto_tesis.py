"""
artefacto_tesis.py
------------------
Genera un dataset enriquecido para Machine Learning y visualizaciones
preliminares para predecir el riesgo de invasiones y movimientos en masa
a nivel de Predios en San Juan de Lurigancho (SJL) utilizando
Feature Engineering Espacial Avanzado.

Entradas:
  - Shapefile CENEPRED: inventario de movimientos en masa (points.shp)
  - Shapefile Predios: cartografía catastral y base territorial de SJL
  - Shapefile Manzanas INEI: datos poblacionales e indicadores demográficos
  - Carpeta Elevación: archivos ráster (.tif) de elevación local
  - Red vial de OpenStreetMap (OSM): descarga automática de calles
  - Shapefile Comisarías: seguridad y control policial
  - Shapefile Tuberías SEDAPAL: acceso a red de servicios básicos (agua)

Salida:
  - Dataset_ML_Invasiones_SJL_Features.csv (matriz de características espaciales lista para ML)
  - graficos/ (carpeta con visualizaciones)
"""

import os
import sys
import warnings
warnings.filterwarnings("ignore")

import pandas as pd
import geopandas as gpd
import matplotlib.pyplot as plt
import seaborn as sns
import numpy as np

# Importación de librerías para análisis espacial
try:
    import osmnx as ox
    OSMNX_DISPONIBLE = True
except ImportError:
    OSMNX_DISPONIBLE = False

try:
    import rasterio
    from rasterio.merge import merge
    import rasterstats
    from rasterstats import zonal_stats
    RASTER_DISPONIBLE = True
except Exception as e:
    print(f"\nError de importación raster: {e}\n")
    RASTER_DISPONIBLE = False

# ==================================================================
# PARAMETRIZACIÓN Y CONFIGURACIÓN GLOBAL
# ==================================================================
DISTRITO_PILOTO = "SJL"
UMBRAL_PENDIENTE_RIESGO = 20.0  # Umbral físico de pendiente (grados) para laderas inestables

MAPEO_DISTRITOS = {
    "SJL": "san_juan_de_lurigancho"
}
nombre_distrito_completo = MAPEO_DISTRITOS[DISTRITO_PILOTO]

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# Carpeta de gráficos
DIR_GRAFICOS = os.path.join(BASE_DIR, "outputs", "graficos")
os.makedirs(DIR_GRAFICOS, exist_ok=True)

# Estilo global de visualización
plt.rcParams.update({
    "font.family"     : "DejaVu Sans",
    "axes.spines.top" : False,
    "axes.spines.right": False,
    "figure.dpi"      : 130,
})
COLOR_OK = "#2E75B6"
COLOR_NG = "#C00000"

def sep(titulo="", ancho=72):
    if titulo:
        pad = (ancho - len(titulo) - 2) // 2
        print(f"\n{'-'*pad} {titulo} {'-'*pad}")
    else:
        print("-" * ancho)

def ok(msg):    print(f"  [OK] {msg}")
def warn(msg):  print(f"  [WARN] {msg}")
def err(msg):   print(f"  [ERROR] {msg}")
def info(msg):  print(f"  [INFO] {msg}")

def guardar(fig, nombre):
    ruta = os.path.join(DIR_GRAFICOS, nombre)
    fig.savefig(ruta, dpi=150, bbox_inches="tight")
    ok(f"Gráfico guardado: graficos/{nombre}")
    plt.close(fig)

def find_shp_in_dir(directory):
    if not os.path.exists(directory):
        raise FileNotFoundError(f"El directorio no existe: {directory}")
    files = [f for f in os.listdir(directory) if f.lower().endswith(".shp")]
    if not files:
        raise FileNotFoundError(f"No se encontró ningún archivo .shp en {directory}")
    return os.path.join(directory, files[0])

# ==================================================================
# FASE 1 - CARGA DE DATOS, FILTRADO ANTI-LEAKAGE Y CORTE ESPACIAL
# ==================================================================
def fase1_carga():
    sep("FASE 1 - Carga de Datos y Reproyección a UTM 18S")
    
    # Determinar rutas basadas en la nueva arquitectura de carpetas modular
    dir_predios = os.path.join(BASE_DIR, "data", "raw", "predios", nombre_distrito_completo)
    dir_inei = os.path.join(BASE_DIR, "data", "raw", "inei", nombre_distrito_completo)
    dir_cenepred = os.path.join(BASE_DIR, "data", "raw", "cenepred")
    dir_minedu = os.path.join(BASE_DIR, "data", "raw", "minedu")
    
    shp_predios = find_shp_in_dir(dir_predios)
    shp_cenepred = find_shp_in_dir(dir_cenepred)
    shp_inei = find_shp_in_dir(dir_inei)
    shp_minedu = find_shp_in_dir(dir_minedu)
    
    # 1. Cargar Predios Catastrales
    info(f"Cargando dataset de predios base para {DISTRITO_PILOTO}...")
    predios = gpd.read_file(shp_predios)
    info(f"Predios cargados: {len(predios)} registros")
    
    if predios.crs is None:
        predios = predios.set_crs(epsg=32718)
    else:
        predios = predios.to_crs(epsg=32718)
        
    # Extraer coordenadas geográficas (Lat/Lon) en WGS84 antes de continuar
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        predios_wgs84 = predios.to_crs(epsg=4326)
        predios["Longitud"] = predios_wgs84.geometry.centroid.x
        predios["Latitud"] = predios_wgs84.geometry.centroid.y
    ok("Coordenadas geográficas Latitud y Longitud (WGS84) extraídas.")

    # renombrar objectid a Mz para mantener compatibilidad
    col_id = "objectid" if "objectid" in predios.columns else predios.columns[0]
    predios["Mz"] = predios[col_id].astype(str).str.strip()
    
    # 4. Prevención de Fuga de Datos (Data Leakage)
    info("Aplicando filtro anti-leakage: excluyendo asentamientos informales ya consolidados...")
    prefixes_excluir = ("A.H", "P.J", "AGRU", "AMPLIACION", "A. H.")
    mask_informal = predios["nom_local"].fillna("").str.startswith(prefixes_excluir)
    predios = predios[~mask_informal].copy()
    ok(f"Predios disponibles remanentes (estatales / equipamiento / regular): {len(predios)} registros")

    # Generar el polígono de límite exterior del distrito para recortes
    info("Generando polígono de límite exterior del distrito...")
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        limite_distrito = gpd.GeoSeries([predios.geometry.union_all()], crs=predios.crs)

    # 2. Cargar y recortar Puntos de Peligro CENEPRED
    info("Cargando y recortando puntos de peligro CENEPRED...")
    puntos = gpd.read_file(shp_cenepred)
    puntos = puntos.to_crs(epsg=32718)
    puntos = gpd.clip(puntos, limite_distrito)
    ok(f"Puntos CENEPRED recortados: {len(puntos)} registros")
    
    # 3. Cargar y recortar Locales Escolares MINEDU
    info("Cargando y recortando locales escolares MINEDU...")
    colegios = gpd.read_file(shp_minedu)
    colegios = colegios.to_crs(epsg=32718)
    colegios = gpd.clip(colegios, limite_distrito)
    ok(f"Locales Escolares recortados: {len(colegios)} registros")

    # 4. Cargar y recortar Comisarías (CENEPRED)
    info("Cargando y recortando comisarías...")
    dir_comisarias = os.path.join(BASE_DIR, "data", "raw", "comisarias")
    shp_comisarias = find_shp_in_dir(dir_comisarias)
    comisarias = gpd.read_file(shp_comisarias)
    comisarias = comisarias.to_crs(epsg=32718)
    comisarias = gpd.clip(comisarias, limite_distrito)
    ok(f"Comisarías recortadas: {len(comisarias)} registros")

    # 5. Cargar y recortar Tuberías de SEDAPAL (Primarias y Secundarias)
    info("Cargando tuberías de SEDAPAL...")
    dir_tub_prim = os.path.join(BASE_DIR, "data", "raw", "sedapal", "tuberias_primarias")
    dir_tub_sec = os.path.join(BASE_DIR, "data", "raw", "sedapal", "tuberias_secundarias")
    shp_prim = find_shp_in_dir(dir_tub_prim)
    shp_sec = find_shp_in_dir(dir_tub_sec)

    tuberias_prim = gpd.read_file(shp_prim).to_crs(epsg=32718)
    tuberias_prim = gpd.clip(tuberias_prim, limite_distrito)
    
    info("Cargando tuberías secundarias SEDAPAL masivas con optimización mask...")
    try:
        tuberias_sec = gpd.read_file(shp_sec, mask=limite_distrito).to_crs(epsg=32718)
    except Exception as e:
        warn(f"Error en carga optimizada con mask: {e}. Cargando completo y recortando...")
        tuberias_sec = gpd.read_file(shp_sec).to_crs(epsg=32718)
        tuberias_sec = gpd.clip(tuberias_sec, limite_distrito)
        
    ok(f"Tuberías primarias recortadas: {len(tuberias_prim)} | secundarias: {len(tuberias_sec)}")
    
    # Combinar tuberías de agua en un solo GeoDataFrame
    tuberias_combinadas = pd.concat([tuberias_prim[["geometry"]], tuberias_sec[["geometry"]]], ignore_index=True)
    tuberias_gdf = gpd.GeoDataFrame(tuberias_combinadas, crs=predios.crs)

    # 6. Cargar Manzanas INEI para demografía
    info("Cargando base de manzanas INEI para cruce demográfico...")
    manzanas_inei = gpd.read_file(shp_inei)
    manzanas_inei = manzanas_inei.to_crs(epsg=32718)
    
    return predios, puntos, colegios, comisarias, tuberias_gdf, manzanas_inei

# ==================================================================
# FASE 2 - CRUCE DEMOGRÁFICO CONTROLADO SIN DUPLICACIONES
# ==================================================================
def fase2_cruce_demografico(predios, manzanas_inei):
    sep("FASE 2 - Cruce Demográfico Controlado sin Duplicaciones (Centroides)")
    
    # Directriz 1: Calcular temporalmente centroides de los predios para sjoin
    predios_centroids = predios[["Mz", "geometry"]].copy()
    predios_centroids["geometry"] = predios_centroids.geometry.centroid
    
    # Seleccionar solo columnas demográficas reales del INEI y geometría para evitar colisiones (ej. Mz)
    demographic_cols = ["T_TOTAL", "T_HOMBRES", "T_MUJERES"]
    present_demog_cols = [c for c in demographic_cols if c in manzanas_inei.columns]
    faltantes = [c for c in demographic_cols if c not in present_demog_cols]
    if faltantes:
        warn(f"Columnas censales ausentes en INEI (no se crearán dummies en cero): {faltantes}")
    manzanas_sub = manzanas_inei[["geometry"] + present_demog_cols]

    # Realizar spatial join con predicate='within' para asociar manzana INEI
    info("Realizando spatial join de centroides con polígonos de manzanas INEI...")
    joined = gpd.sjoin(predios_centroids, manzanas_sub, how="left", predicate="within")

    # Sanitizar y rellenar nulos de las variables demográficas presentes
    for col in present_demog_cols:
        joined[col] = pd.to_numeric(joined[col], errors="coerce").fillna(0.0)

    demog_df = joined[["Mz"] + present_demog_cols].drop_duplicates(subset=["Mz"])

    # Fusionar las columnas de vuelta al dataset de predios poligonales original
    predios = predios.merge(demog_df, on="Mz", how="left")

    # Rellenar cualquier valor nulo remanente
    for col in present_demog_cols:
        predios[col] = predios[col].fillna(0.0)

    ok(f"Variables demográficas reales integradas ({present_demog_cols}). Filas finales: {len(predios)}")
    return predios

# ==================================================================
# FASE 3 - GENERACIÓN DE VARIABLES ESPACIALES (UTM METROS)
# ==================================================================
def fase3_espacial_avanzado(predios, puntos_cenepred, colegios, comisarias, tuberias_gdf):
    sep("FASE 3 - Generación de Variables Espaciales")
    info("Calculando variables espaciales en proyección UTM Zona 18S...")
    
    # Variable objetivo (intersección espacial de predio con peligro CENEPRED)
    join_espacial = gpd.sjoin(predios, puntos_cenepred, how="left", predicate="intersects")
    conteo_peligros = join_espacial.groupby("Mz")["index_right"].count().reset_index()
    conteo_peligros = conteo_peligros.rename(columns={"index_right": "CONTEO_PELIGROS"})
    
    # Centroides de predios para distancias consistentes
    predios_centroids = predios.copy()
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        predios_centroids.geometry = predios_centroids.geometry.centroid

    # Variable 1: DIST_HUAICO (distancia al peligro geológico más cercano)
    nearest_puntos = gpd.sjoin_nearest(
        predios_centroids[["Mz", "geometry"]], 
        puntos_cenepred[["geometry"]], 
        how="left", 
        distance_col="DIST_HUAICO"
    )
    dist_huaico_df = nearest_puntos.groupby("Mz")["DIST_HUAICO"].min().reset_index()
    ok("Variable DIST_HUAICO creada.")

    # Variable 2: DIST_CALLE (distancia a vías de OSM)
    dist_calle_df = pd.DataFrame({"Mz": predios["Mz"], "DIST_CALLE": 0.0})
    if OSMNX_DISPONIBLE:
        try:
            info("Descargando red vial de San Juan de Lurigancho desde OpenStreetMap...")
            G = ox.graph_from_place('San Juan de Lurigancho, Lima, Peru', network_type='drive')
            edges = ox.graph_to_gdfs(G, nodes=False, edges=True)
            edges_utm = edges.to_crs(epsg=32718)
            calles_geoms = edges_utm[["geometry"]].copy()
            calles_geoms["calle_id"] = range(len(calles_geoms))
            
            info("Calculando distancia a vías utilizando los centroides de los predios...")
            nearest_calles = gpd.sjoin_nearest(
                predios_centroids[["Mz", "geometry"]], 
                calles_geoms, 
                how="left", 
                distance_col="DIST_CALLE"
            )
            dist_calle_df = nearest_calles.groupby("Mz")["DIST_CALLE"].min().reset_index()
            ok("Variable DIST_CALLE calculada y agregada.")
        except Exception as e:
            warn(f"Error en descarga de OSM, se asume DIST_CALLE = 0.0. Detalles: {e}")
    else:
        warn("Librería 'osmnx' no instalada. Omitiendo cálculo de DIST_CALLE (valor 0.0).")

    # Variable 3: PENDIENTE_MEDIA (pendiente promedio del predio)
    pendiente_df = pd.DataFrame({"Mz": predios["Mz"], "PENDIENTE_MEDIA": 0.0})
    dir_elevacion = os.path.join(BASE_DIR, "data", "raw", "elevacion")
    
    if RASTER_DISPONIBLE and os.path.exists(dir_elevacion):
        try:
            tif_files = [os.path.join(dir_elevacion, f) for f in os.listdir(dir_elevacion) if f.lower().endswith(".tif")]
            if len(tif_files) > 0:
                info(f"Buscando archivos raster .tif de elevación en {dir_elevacion}")
                src_files = [rasterio.open(fp) for fp in tif_files]
                raster_crs = src_files[0].crs
                mosaic, out_trans = merge(src_files)
                for src in src_files:
                    src.close()
                
                dem = mosaic[0]
                info("Calculando inclinación de pendiente en grados...")
                dy, dx = np.gradient(dem, 12.5)
                slope_deg = np.degrees(np.arctan(np.sqrt(dx**2 + dy**2)))
                
                predios_validos = predios[predios.geometry.is_valid & ~predios.geometry.is_empty].copy()
                if predios_validos.crs != raster_crs:
                    predios_para_zonal = predios_validos.to_crs(raster_crs)
                else:
                    predios_para_zonal = predios_validos
                
                stats = zonal_stats(
                    predios_para_zonal, 
                    slope_deg, 
                    affine=out_trans, 
                    stats="mean", 
                    nodata=np.nan
                )
                predios_validos["PENDIENTE_MEDIA"] = [s["mean"] if s["mean"] is not None else 0.0 for s in stats]
                pendiente_df = pd.DataFrame(predios_validos[["Mz", "PENDIENTE_MEDIA"]])
                ok("Variable PENDIENTE_MEDIA calculada.")
            else:
                warn("No se encontraron archivos .tif de elevación.")
        except Exception as e:
            warn(f"Error procesando raster de elevación: {e}")
    else:
        warn("Librería rasterio o archivos de elevación no encontrados.")

    # Variable 4: DIST_COLEGIO
    info("Calculando distancia euclidiana métrica al local escolar más cercano...")
    nearest_colegios = gpd.sjoin_nearest(
        predios_centroids[["Mz", "geometry"]],
        colegios[["geometry"]],
        how="left",
        distance_col="DIST_COLEGIO"
    )
    dist_colegio_df = nearest_colegios.groupby("Mz")["DIST_COLEGIO"].min().reset_index()
    ok("Variable DIST_COLEGIO creada.")

    # Variable 5: DIST_COMISARIA (Distancia a comisaría)
    info("Calculando distancia euclidiana métrica a la comisaría más cercana...")
    nearest_comisarias = gpd.sjoin_nearest(
        predios_centroids[["Mz", "geometry"]],
        comisarias[["geometry"]],
        how="left",
        distance_col="DIST_COMISARIA"
    )
    dist_comisaria_df = nearest_comisarias.groupby("Mz")["DIST_COMISARIA"].min().reset_index()
    ok("Variable DIST_COMISARIA creada.")

    # Variable 6: DIST_TUBERIA_AGUA (Distancia a tubería de SEDAPAL combinada)
    info("Calculando distancia euclidiana métrica a la tubería de agua más cercana (SEDAPAL)...")
    nearest_tuberias = gpd.sjoin_nearest(
        predios_centroids[["Mz", "geometry"]],
        tuberias_gdf[["geometry"]],
        how="left",
        distance_col="DIST_TUBERIA_AGUA"
    )
    dist_tuberia_df = nearest_tuberias.groupby("Mz")["DIST_TUBERIA_AGUA"].min().reset_index()
    ok("Variable DIST_TUBERIA_AGUA creada.")

    # Unificar todas las variables al predio
    predios_unicos = predios.drop_duplicates(subset=["Mz"]).copy()
    predios_final = predios_unicos.merge(conteo_peligros, on="Mz", how="left")
    predios_final = predios_final.merge(dist_huaico_df, on="Mz", how="left")
    predios_final = predios_final.merge(dist_calle_df, on="Mz", how="left")
    predios_final = predios_final.merge(pendiente_df, on="Mz", how="left")
    predios_final = predios_final.merge(dist_colegio_df, on="Mz", how="left")
    predios_final = predios_final.merge(dist_comisaria_df, on="Mz", how="left")
    predios_final = predios_final.merge(dist_tuberia_df, on="Mz", how="left")
    
    # Rellenar nulos remanentes
    predios_final["CONTEO_PELIGROS"] = predios_final["CONTEO_PELIGROS"].fillna(0).astype(int)
    for col in ["DIST_HUAICO", "DIST_CALLE", "PENDIENTE_MEDIA", "DIST_COLEGIO", "DIST_COMISARIA", "DIST_TUBERIA_AGUA"]:
        predios_final[col] = predios_final[col].fillna(0.0)
        
    ok("Unión de variables espaciales completada.")
    return predios_final

# ==================================================================
# FASE 4 - VARIABLE OBJETIVO (TARGET ML) Y REGLA DE RIESGO
# ==================================================================
def fase4_features(df):
    sep("FASE 4 - Definición de Variable Objetivo (Consistencia de Riesgo)")
    
    # Directriz 2: RIESGO_ALTO se define por intersección con peligros CENEPRED (CONTEO_PELIGROS > 0)
    # o laderas inestables (PENDIENTE_MEDIA > UMBRAL_PENDIENTE_RIESGO)
    mask_riesgo = (df["CONTEO_PELIGROS"] > 0) | (df["PENDIENTE_MEDIA"] > UMBRAL_PENDIENTE_RIESGO)
    df["RIESGO_ALTO"] = mask_riesgo.astype(int)
    
    ok(f"Variable objetivo RIESGO_ALTO definida. Total en Riesgo Alto: {df['RIESGO_ALTO'].sum()} de {len(df)}")
    return df

# ==================================================================
# FASE 5 - VISUALIZACIONES A NIVEL DE PREDIO
# ==================================================================
def fase5_visualizaciones(df):
    sep("FASE 5 - Generación de Visualizaciones")
    
    # Convertir a WGS84 para visualización cartográfica estándar
    df_grafico = df.to_crs(epsg=4326)
    
    # 1. Mapa de Coropletas de Riesgo Alto
    fig, ax = plt.subplots(figsize=(10, 10))
    df_grafico.plot(column="RIESGO_ALTO", cmap="coolwarm", categorical=True, legend=True, ax=ax, alpha=0.8,
            legend_kwds={"loc": "lower left", "title": "Riesgo Alto", "labels": ["Bajo (0)", "Alto (1)"]})
    ax.set_title(f"Riesgo de Invasiones por Predio Catastral\n({DISTRITO_PILOTO})", fontsize=13, fontweight="bold", pad=12)
    ax.set_xlabel("Longitud"); ax.set_ylabel("Latitud")
    ax.grid(True, linestyle="--", alpha=0.35)
    guardar(fig, "01_mapa_riesgo_sjl.png")
    
    # 2. Distribución y balance
    fig, axes = plt.subplots(1, 2, figsize=(12, 5))
    counts = df["RIESGO_ALTO"].value_counts()
    
    labels = [f"Bajo (0) - {counts.get(0,0)}"]
    if 1 in counts:
        labels.append(f"Alto (1) - {counts.get(1,0)}")
        
    axes[0].pie(counts.values, labels=labels,
                colors=[COLOR_OK, COLOR_NG][:len(counts)], autopct="%1.1f%%", startangle=90,
                wedgeprops={"edgecolor": "white", "linewidth": 2})
    axes[0].set_title("Balance del Target (Dataset Predios)", fontsize=12, fontweight="bold")
    
    axes[1].hist(df["DIST_TUBERIA_AGUA"], bins=20, color=COLOR_OK, edgecolor="white", alpha=0.85)
    axes[1].set_title("Distribución de DIST_TUBERIA_AGUA (m)\n(Distancia a red SEDAPAL)", fontsize=12, fontweight="bold")
    axes[1].set_xlabel("Metros a Tubería de Agua")
    axes[1].set_ylabel("Cantidad de Predios")
    axes[1].grid(axis="y", linestyle="--", alpha=0.4)
    
    plt.suptitle(f"Análisis Exploratorio a Nivel Predio - {DISTRITO_PILOTO}", fontsize=14, fontweight="bold", y=1.02)
    plt.tight_layout()
    guardar(fig, "02_distribucion_riesgo_sjl.png")

# ==================================================================
# FASE 6 - EXPORTACIÓN DE DATASET ENRIQUECIDO
# ==================================================================
def fase6_exportacion(df):
    sep("FASE 6 - Limpieza y Exportación de Dataset")
    
    # Guardar la columna de geometría para referencia pero exportar CSV tabular sin geometría
    df_export = df.drop(columns=["geometry"], errors="ignore")
    
    # Eliminar columnas secundarias/metadatos no requeridos
    cols_basura = [
        "contacto", "descargar", "whatsapp", "Nombre", 
        "Apellido", "ARCHIVO", "DESCRIPCIO", "CODCCPP", "LLAVE_MZS", "correo"
    ]
    df_export = df_export.drop(columns=cols_basura, errors="ignore")
    
    # Limpieza insensible a mayúsculas/minúsculas de cualquier campo basura residual
    cols_a_borrar_insensibles = [c for c in df_export.columns if c.lower() in [x.lower() for x in cols_basura]]
    if cols_a_borrar_insensibles:
        df_export = df_export.drop(columns=cols_a_borrar_insensibles, errors="ignore")
        info(f"Metadatos innecesarios removidos: {cols_a_borrar_insensibles}")

    # Deduplicación por Mz
    n_antes = len(df_export)
    df_export = df_export.drop_duplicates(subset=["Mz"])
    n_despues = len(df_export)
    ok(f"Deduplicación completada. Se redujo de {n_antes} a {n_despues} registros únicos.")

    # Asegurar que las columnas clave estén al inicio
    cols_front = ["Mz", "Latitud", "Longitud", "RIESGO_ALTO", "CONTEO_PELIGROS", "DIST_HUAICO", "DIST_CALLE", "PENDIENTE_MEDIA", "DIST_COLEGIO", "DIST_COMISARIA", "DIST_TUBERIA_AGUA"]
    cols_front = [c for c in cols_front if c in df_export.columns]
    cols_other = [c for c in df_export.columns if c not in cols_front]
    df_export = df_export[cols_front + cols_other]
    
    # Guardar a CSV
    ruta_salida = os.path.join(BASE_DIR, "data", "processed", f"Dataset_ML_Invasiones_{DISTRITO_PILOTO}_Features.csv")
    df_export.to_csv(ruta_salida, index=False, encoding="utf-8-sig")
    ok(f"Dataset de Predios exportado en: {ruta_salida}")
    return df_export

# ==================================================================
# EJECUCIÓN PRINCIPAL
# ==================================================================
def main():
    print("\n" + "="*72)
    print(f"  ARTEFACTO DE TESIS (PREDIOS) - ETL & ADVANCED SPATIAL FEATURE ENGINEERING")
    print(f"  Predicción de Riesgo de Invasiones - Piloto: {DISTRITO_PILOTO}")
    print("="*72 + "\n")

    # 1. Carga, Filtrado y Recorte Espacial
    predios, puntos, colegios, comisarias, tuberias_gdf, manzanas_inei = fase1_carga()
    
    # 2. Cruce demográfico controlado sin duplicaciones
    predios = fase2_cruce_demografico(predios, manzanas_inei)
    
    # 3. Generación de variables espaciales
    predios_spatial = fase3_espacial_avanzado(predios, puntos, colegios, comisarias, tuberias_gdf)
    
    # 4. Target y Regla de consistencia física
    predios_feat = fase4_features(predios_spatial)
    
    # 5. Visualizaciones preliminares
    fase5_visualizaciones(predios_feat)
    
    # 6. Exportar dataset
    df_ml = fase6_exportacion(predios_feat)
    
    sep("RESUMEN DE PROCESAMIENTO ESPACIAL")
    ok(f"Total Predios Procesados: {len(df_ml)}")
    ok(f"Predios en Riesgo Alto (Target): {df_ml['RIESGO_ALTO'].sum()}")
    ok(f"Nuevas Variables Espaciales      : DIST_HUAICO, DIST_CALLE, PENDIENTE_MEDIA, DIST_COLEGIO, DIST_COMISARIA, DIST_TUBERIA_AGUA")
    ok(f"Total de Atributos Predictivos   : {df_ml.shape[1] - 4}")
    print("\nProceso finalizado exitosamente.\n")

if __name__ == "__main__":
    main()