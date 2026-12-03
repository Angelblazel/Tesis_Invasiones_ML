# Datos Técnicos Oficiales del SSTD — Piloto San Juan de Lurigancho (SJL)

* **Fecha de corte experimental:** 2026-11-23
* **Universo catastral saneado:** `71,704` predios disponibles (`EPSG:32718` → web `EPSG:4326`)
* **Distribución de clase objetivo (`RIESGO_ALTO`):** `1,798` positivos (`2.51%`) | `69,906` negativos (`97.49%`)
* **Partición:** 80/20 estratificado (`57,363` Train / `14,341` Test con `360` positivos) + SMOTE confinado por fold
* **Modelo ganador (`p >= 0.70`):** `XGBoost Optimizado` (`n_estimators=120`, `max_depth=7`, `learning_rate=0.1`, `subsample=0.8`, `colsample_bytree=1.0`, `F1 CV=0.5839`)
* **Política anti-leakage:** `PENDIENTE_MEDIA` y `CONTEO_PELIGROS` excluidos del vector predictor `X`; `PENDIENTE_MEDIA` se mantiene como filtro territorial y variable de explicabilidad local (XAI).

---

## 1. Comparativa de Modelos en Test Set (`n = 14,341`)

| Modelo | Umbral | Precision | Recall | F1-Score | Kappa | ROC-AUC | PR-AUC | Accuracy | VN (TN) | FP | FN | VP (TP) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| Random Forest Optimizado | 0.50 | 37.87% | 92.78% | 53.78% | 0.5208 | 0.9852 | 0.5404 | 96.00% | 13,433 | 548 | 26 | 334 |
| Random Forest Optimizado | 0.70 | 43.60% | 88.06% | 58.33% | 0.5688 | 0.9852 | 0.5404 | 96.84% | 13,571 | 410 | 43 | 317 |
| Gradient Boosting Optimizado | 0.50 | 29.23% | 94.44% | 44.65% | 0.4244 | 0.9817 | 0.4955 | 94.12% | 13,158 | 823 | 20 | 340 |
| Gradient Boosting Optimizado | 0.70 | 35.63% | 90.56% | 51.14% | 0.4931 | 0.9817 | 0.4955 | 95.66% | 13,392 | 589 | 34 | 326 |
| **XGBoost Optimizado** | 0.50 | 45.24% | 92.50% | 60.77% | 0.5940 | 0.9853 | 0.5681 | 97.00% | 13,578 | 403 | 27 | 333 |
| **XGBoost Optimizado** *(Ganador)* | **0.70** | **50.16%** | **88.61%** | **64.06%** | **0.6287** | **0.9853** | **0.5681** | **97.50%** | **13,664** | **317** | **41** | **319** |
| Regresion Logistica | 0.50 | 16.66% | 90.83% | 28.15% | 0.2497 | 0.9420 | 0.2586 | 88.36% | 12,345 | 1,636 | 33 | 327 |
| Regresion Logistica | 0.70 | 25.28% | 80.28% | 38.46% | 0.3601 | 0.9420 | 0.2586 | 93.55% | 13,127 | 854 | 71 | 289 |

---

## 2. Importancia de las 8 Variables Predictoras Limpias (`XGBoost Optimizado`)

| Orden | Variable (`X`) | Descripción técnica | Importancia (%) |
| :---: | :--- | :--- | :---: |
| 1 | `T_TOTAL` | Población total de manzana (INEI) | **62.33%** |
| 2 | `DIST_COLEGIO` | Distancia a local escolar MINEDU | **10.04%** |
| 3 | `DIST_COMISARIA` | Distancia a comisaría PNP | **7.70%** |
| 4 | `shape_leng` | Perímetro catastral del predio (m) | **5.52%** |
| 5 | `DIST_HUAICO` | Distancia a peligro geológico CENEPRED | **4.25%** |
| 6 | `DIST_TUBERIA_AGUA` | Distancia a red hídrica SEDAPAL | **4.05%** |
| 7 | `DIST_CALLE` | Distancia a red vial OSM | **3.68%** |
| 8 | `shape_Area` | Área catastral del predio (m²) | **2.42%** |

---

## 3. Barrido de Umbrales (`XGBoost Optimizado`, `0.50` a `0.95`)

| Umbral ($p$) | VP (TP) | FP | FN | VN (TN) | Precision | Recall | F1-Score | Kappa | Predios Priorizados SJL |
| :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| 0.50 | 333 | 403 | 27 | 13,578 | 45.24% | 92.50% | 60.77% | 0.5940 | 3,550 |
| 0.55 | 325 | 386 | 35 | 13,595 | 45.71% | 90.28% | 60.69% | 0.5934 | 3,442 |
| 0.60 | 321 | 367 | 39 | 13,614 | 46.66% | 89.17% | 61.26% | 0.5994 | 3,333 |
| 0.65 | 320 | 341 | 40 | 13,640 | 48.41% | 88.89% | 62.68% | 0.6143 | 3,223 |
| **0.70** *(Operativo)* | **319** | **317** | **41** | **13,664** | **50.16%** | **88.61%** | **64.06%** | **0.6287** | **3,109** |
| 0.75 | 313 | 295 | 47 | 13,686 | 51.48% | 86.94% | 64.67% | 0.6352 | 2,990 |
| 0.80 | 304 | 281 | 56 | 13,700 | 51.97% | 84.44% | 64.34% | 0.6319 | 2,866 |
| 0.85 | 295 | 256 | 65 | 13,725 | 53.54% | 81.94% | 64.76% | 0.6366 | 2,701 |
| 0.90 | 266 | 218 | 94 | 13,763 | 54.96% | 73.89% | 63.03% | 0.6194 | 2,445 |
| 0.95 | 219 | 159 | 141 | 13,822 | 57.94% | 60.83% | 59.35% | 0.5828 | 1,916 |

---

## 4. Validación Cruzada Espacial (`Spatial Block CV`, $K = 5$) vs. Aleatoria Estratificada

| Modelo | Umbral | F1 Random CV (Media ± DE) | F1 Spatial CV (Media ± DE) | $\Delta$F1 Espacial | ROC-AUC Spatial CV | Kappa Spatial CV |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| Random Forest Optimizado | 0.50 | 0.533 ± 0.008 | 0.364 ± 0.031 | -0.1691 | 0.9480 ± 0.0186 | 0.3455 ± 0.0334 |
| Random Forest Optimizado | 0.70 | 0.581 ± 0.013 | 0.262 ± 0.163 | -0.3182 | 0.9480 ± 0.0186 | 0.2494 ± 0.1619 |
| Gradient Boosting Optimizado | 0.50 | 0.443 ± 0.007 | 0.373 ± 0.065 | -0.0692 | 0.9409 ± 0.0201 | 0.3498 ± 0.0693 |
| Gradient Boosting Optimizado | 0.70 | 0.503 ± 0.005 | **0.378 ± 0.050** | -0.1244 | 0.9409 ± 0.0201 | **0.3586 ± 0.0554** |
| XGBoost Optimizado | 0.50 | 0.601 ± 0.005 | 0.299 ± 0.079 | -0.3023 | 0.9137 ± 0.0286 | 0.2785 ± 0.0799 |
| XGBoost Optimizado | 0.70 | 0.632 ± 0.016 | 0.282 ± 0.105 | -0.3506 | 0.9137 ± 0.0286 | 0.2650 ± 0.1033 |
| Regresion Logistica | 0.50 | 0.287 ± 0.009 | 0.289 ± 0.098 | +0.0018 | 0.9093 ± 0.0376 | 0.2584 ± 0.1040 |
| Regresion Logistica | 0.70 | 0.371 ± 0.011 | 0.356 ± 0.109 | -0.0150 | 0.9093 ± 0.0376 | 0.3321 ± 0.1152 |

### Distribución Territorial por Macrosector Latitudinal de SJL

| Macrosector | Predios Totales | Alertas ($p \ge 0.50$) | Críticos ($p \ge 0.70$) | Pendiente Media (°) | Probabilidad Media |
| :--- | :---: | :---: | :---: | :---: | :---: |
| Norte | 14,341 | 942 | **851** | 3.47° | 0.0682 |
| Centro-Norte | 14,341 | 414 | 349 | 3.52° | 0.0313 |
| Centro | 14,340 | 843 | 770 | 3.68° | 0.0628 |
| Centro-Sur | 14,341 | 630 | 519 | 3.30° | 0.0536 |
| Sur | 14,341 | 721 | 620 | 3.24° | 0.0583 |
| **Total SJL** | **71,704** | **3,550** | **3,109** | — | — |

---

## 5. Matriz de Casos de Prueba Funcionales (`CP-08` a `CP-12`)

| Código | Módulo SSTD | Entrada / Acción Medida | Comportamiento Esperado | Salida Real Verificada |
| :--- | :--- | :--- | :--- | :--- |
| **CP-08** | Visor WebGL y Capas Contextuales (`MapView.tsx`) | Carga inicial `GET /api/predios?min_prob=0.70` + `GET /api/capas/{cenepred,comisarias,colegios,sectores}` + alternancia de tema Claro/Oscuro | Encuadre `fitBounds` sobre SJL (`[-77.03, -12.04, -76.92, -11.92]`), polígonos sobre CARTO GL sin API Key y preservación de capas al cambiar estilo | `3,109` predios renderizados (`3,550` totales en `predios_sjl_sstd.geojson`, `3,052.0 KB`), `6` CENEPRED, `6` comisarías, `358` colegios, `5` sectores; `200 OK` |
| **CP-09** | Simulador de Umbral Operativo (`ControlRail.tsx`) | Desplazamiento de umbral $p = 0.50 \rightarrow 0.70 \rightarrow 0.95$ | Recálculo inmediato de predios priorizados, Precision/Recall, trade-off `FP`/`FN` y jornadas-cuadrilla (`25 predios/día`) | `3,550` (`142` jorn.) $\rightarrow$ `3,109` (`125` jorn.) $\rightarrow$ `1,916` (`77` jorn.); `FP` Test baja `403` $\rightarrow$ `317` $\rightarrow$ `159` y `Precision` sube `45.24%` $\rightarrow$ `50.16%` $\rightarrow$ `57.94%` |
| **CP-10** | Filtros Multicriterio Min/Max y Autocompletado (`ControlRail.tsx`, `PriorizacionTable.tsx`, `api_sstd.py`) | Filtro `min_prob=0.70`, `min_pendiente=20`, `max_dist_agua=300`, `sector=Norte`; rango invertido `min_prob=0.80, max_prob=0.60`; búsqueda `q=Campoy` y `q=97` | Filtrado exacto ordenado desde Rank `#1`, rechazo HTTP `422` en rangos invertidos y sugerencias agrupadas por localidad/ID | `343` predios en Sector Norte (`1,272` en todo SJL); rango invertido $\rightarrow$ `HTTP 422`; `q=Campoy` $\rightarrow$ `8` localidades; `q=97` $\rightarrow$ `10` predios |
| **CP-11** | Drawer de Ficha Predial e Interpretabilidad XAI (`PredioDrawer.tsx`) | `GET /api/predios/973903` (Rank `#1`) y consulta negativa `GET /api/predios/999999999` | Despliegue de coordenadas WGS84 + UTM 18S, comparación de 7 variables vs. mediana distrital y error controlado `404` | `HTTP 200` (`ASOC LA MIRA DEL EXITO`, `99.60%`, `23.04°`, `Norte`, factor `Pendiente elevada del terreno` + `Lejanía a comisaría PNP`); inexistente $\rightarrow$ `HTTP 404` (`HTTP_404`) |
| **CP-12** | Exportación de Hojas de Ruta Operativas (`PriorizacionTable.tsx`, `api_sstd.py`) | `POST /api/reportes/ruta-fiscalizacion` (Top `10`, `min_prob=0.70`, `min_pendiente=15`, `Cuadrilla Municipal SJL-01`, formatos `CSV` y `PDF`) | Descarga binaria de `CSV` UTF-8 BOM y `PDF` apaisado A4 con coordenadas UTM/WGS84, nivel `(Crítico)` y justificación técnica | `CSV` `200 OK` (`11` líneas, `3,897` bytes); `PDF` `200 OK` (`4,203` bytes, cabecera `%PDF-`, coordenadas en una línea sin ruptura) |
