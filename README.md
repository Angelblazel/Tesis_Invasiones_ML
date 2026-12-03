# Predicción de Riesgo de Invasiones Urbanas — SJL

Repositorio del sistema de soporte a la toma de decisiones (SSTD) desarrollado para la tesis de Ingeniería de Sistemas (FISI-UNMSM), aplicado al distrito de San Juan de Lurigancho, Lima.

Integra procesamiento geoespacial en proyección UTM 18S (`EPSG:32718`), modelado predictivo supervisado sobre `71,704` predios catastrales disponibles y un visor web interactivo para priorización territorial y generación de hojas de ruta municipales.

## Estructura

- `scripts/artefacto_tesis.py`: cruce espacial (predios, CENEPRED, INEI, MINEDU, comisarías, tuberías SEDAPAL, vías OSM y DEM) y generación de `data/processed/Dataset_ML_Invasiones_SJL_Features.csv`.
- `scripts/modelado_predictivo.py`: entrenamiento y evaluación (Random Forest, Gradient Boosting, XGBoost y Regresión Logística) con SMOTE encapsulado por fold, ajuste de umbral (`p >= 0.70`) y validación cruzada espacial por bloques (`K=5`).
- `scripts/exportar_sstd.py`: exportación de geometrías simplificadas a WGS84 (`outputs/sstd/predios_sjl_sstd.geojson`), capas contextuales y métricas de explicabilidad local.
- `backend/api_sstd.py`: API REST en FastAPI para consultas multicriterio, autocompletado territorial y descarga de rutas de fiscalización en CSV y PDF.
- `frontend/`: interfaz web en React, TypeScript, Tailwind CSS y MapLibre GL JS.
- `models/` y `outputs/sstd/`: modelo serializado (`XGBoost Optimizado`) y artefactos precalculados listos para levantar el visor.

## Ejecución local

Los insumos crudos (`data/raw/`) no se incluyen en el repositorio por peso (>1.2 GB), pero el dataset procesado y los archivos de `outputs/sstd/` ya vienen listos para ejecutar el sistema web y el entrenamiento directamente.

### 1. Backend (desde la raíz del repositorio)

```bash
python -m venv .venv
# Linux / macOS:
source .venv/bin/activate
# Windows PowerShell:
# .\.venv\Scripts\Activate.ps1

pip install fastapi uvicorn pydantic reportlab
uvicorn backend.api_sstd:app --host 127.0.0.1 --port 8000
```

*(Si también vas a re-ejecutar `scripts/modelado_predictivo.py`, instala además `pandas numpy scikit-learn imbalanced-learn xgboost joblib matplotlib seaborn`.)*

### 2. Frontend (en otra terminal, dentro de `frontend/`)

```bash
cd frontend
npm install
npm run dev
```

Abrir `http://localhost:5173`. Vite redirige automáticamente las peticiones `/api` hacia el backend en el puerto `8000`.

## Resultados base del modelo vigente

- Modelo seleccionado (`p >= 0.70`): `XGBoost Optimizado` (`F1 = 64.06%`, `Precision = 50.16%`, `Recall = 88.61%`, `ROC-AUC = 0.9853` en conjunto de prueba).
- Predios priorizados en SJL: `3,109` lotes críticos (`p >= 0.70`) de `71,704` analizados.
- Tablas completas de métricas, barrido de umbrales y validación espacial en `docs/DATOS_TECNICOS_SSTD.md`.
