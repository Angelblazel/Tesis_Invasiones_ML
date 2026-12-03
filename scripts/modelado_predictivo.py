"""
modelado_predictivo.py
----------------------
Script de Modelado Predictivo limpio (sin Data Leakage) para predecir RIESGO_ALTO
a nivel de Predios en San Juan de Lurigancho (SJL):
  - Saneamiento estricto de variables predictoras (accesibilidad urbana, servicios y demografía).
  - Pipelines con SMOTE y escalado encapsulados por fold (cero fuga en validación).
  - Optimización con RandomizedSearchCV (n_iter=10, scoring='f1', cv=3) y baseline lineal.
  - Barrido sistemático de umbrales [0.50..0.90] y validación por Spatial Block CV (K=5).
  - Serialización del modelo ganador, hiperparámetros y contrato de features en models/.
"""

import os
import sys
import json
import tempfile
import warnings
warnings.filterwarnings("ignore")

os.environ.setdefault("MPLCONFIGDIR", os.path.join(tempfile.gettempdir(), "mplconfig_tesis"))
import matplotlib
matplotlib.use("Agg")

import joblib
from joblib import Parallel, delayed
import numpy as np
import pandas as pd
import matplotlib.pyplot as plt
import seaborn as sns

from sklearn.base import clone
from sklearn.model_selection import (
    train_test_split,
    RandomizedSearchCV,
    StratifiedKFold,
    StratifiedGroupKFold,
)
from sklearn.preprocessing import StandardScaler
from sklearn.ensemble import RandomForestClassifier, GradientBoostingClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (
    confusion_matrix,
    accuracy_score,
    precision_score,
    recall_score,
    f1_score,
    cohen_kappa_score,
    roc_auc_score,
    average_precision_score,
    precision_recall_curve,
)
from imblearn.pipeline import Pipeline as ImbPipeline
from imblearn.over_sampling import SMOTE
from xgboost import XGBClassifier

# ══════════════════════════════════════════════════════════════════
#  CONFIGURACIÓN DE RUTAS Y CONSTANTES
# ══════════════════════════════════════════════════════════════════
DISTRITO_PILOTO = "SJL"
RANDOM_STATE = 42
UMBRAL_OPERATIVO = 0.70
UMBRALES_BARRIDO = [0.50, 0.55, 0.60, 0.65, 0.70, 0.75, 0.80, 0.85, 0.90, 0.95]

FEATURES_ESPERADAS = [
    "DIST_HUAICO",
    "DIST_CALLE",
    "DIST_COLEGIO",
    "DIST_COMISARIA",
    "DIST_TUBERIA_AGUA",
    "shape_Area",
    "shape_leng",
    "T_TOTAL",
]

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RUTA_DATASET = os.path.join(
    BASE_DIR, "data", "processed", f"Dataset_ML_Invasiones_{DISTRITO_PILOTO}_Features.csv"
)
RUTA_OUTPUTS = os.path.join(BASE_DIR, "outputs")
RUTA_GRAFICOS = os.path.join(RUTA_OUTPUTS, "graficos")
RUTA_MODELS = os.path.join(BASE_DIR, "models")

os.makedirs(RUTA_GRAFICOS, exist_ok=True)
os.makedirs(RUTA_MODELS, exist_ok=True)

plt.rcParams.update({
    "font.family"      : "DejaVu Sans",
    "axes.spines.top"  : False,
    "axes.spines.right": False,
    "figure.dpi"       : 130,
})


def sep(titulo="", ancho=72):
    if titulo:
        pad = max(2, (ancho - len(titulo) - 2) // 2)
        print(f"\n{'=' * pad} {titulo} {'=' * pad}", flush=True)
    else:
        print("=" * ancho, flush=True)


def ok(msg):    print(f"  [OK] {msg}", flush=True)
def warn(msg):  print(f"  [WARN] {msg}", flush=True)
def err(msg):   print(f"  [ERROR] {msg}", flush=True)
def info(msg):  print(f"  [INFO] {msg}", flush=True)


def _to_native(obj):
    """Convierte tipos de NumPy a tipos nativos serializables en JSON."""
    if isinstance(obj, dict):
        return {str(k): _to_native(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [_to_native(v) for v in obj]
    if isinstance(obj, np.integer):
        return int(obj)
    if isinstance(obj, np.floating):
        return float(obj)
    if isinstance(obj, np.bool_):
        return bool(obj)
    if isinstance(obj, np.ndarray):
        return obj.tolist()
    return obj


# ══════════════════════════════════════════════════════════════════
#  1. CARGA Y SANEAMIENTO DE FEATURES (CERO DATA LEAKAGE)
# ══════════════════════════════════════════════════════════════════
def cargar_y_preparar_datos():
    sep("1. CARGA Y SANEAMIENTO ESTRICTO DE FEATURES")

    if not os.path.exists(RUTA_DATASET):
        err(f"El dataset procesado no existe en: {RUTA_DATASET}")
        sys.exit(1)

    df = pd.read_csv(RUTA_DATASET)
    ok(f"Dataset cargado. Dimensiones iniciales: {df.shape[0]} filas x {df.shape[1]} columnas.")

    target_col = "RIESGO_ALTO"
    if target_col not in df.columns or "Latitud" not in df.columns:
        err("Faltan columnas obligatorias ('RIESGO_ALTO' o 'Latitud') en el dataset.")
        sys.exit(1)

    nulos_totales = int(df.isna().sum().sum())
    info(f"Nulos totales en dataset crudo: {nulos_totales}")

    y = df[target_col].astype(int)

    # Crear K=5 bloques latitudinales ANTES de excluir Latitud de X
    spatial_blocks = pd.qcut(df["Latitud"], q=5, labels=False).astype(int)
    resumen_bloques = (
        pd.DataFrame({"Bloque": spatial_blocks, "Target": y})
        .groupby("Bloque")["Target"]
        .agg(Predios="count", Positivos="sum")
    )
    info("Bloques latitudinales creados para Spatial Block CV (K=5):")
    for b_id, row in resumen_bloques.iterrows():
        tasa = row["Positivos"] / row["Predios"]
        print(f"    - Bloque {b_id}: {int(row['Predios'])} predios | {int(row['Positivos'])} positivos ({tasa:.2%})")

    cols_cero_constantes = ["POB_TOTAL", "VIV_TOTAL", "estado"]
    cols_id_geom_meta = [
        "Mz", "UBIGEO", "MANZANA_ID", "CODCCPP", "LLAVE_MZS", "CODIGO",
        "geometry", "objectid", "objectid_1", "cod_dist", "nom_local",
        "shape_Le_1", "contacto", "descargar",
        "whatsapp", "Nombre", "Apellido", "ARCHIVO", "DESCRIPCIO", "correo",
    ]
    cols_coordenadas = ["Latitud", "Longitud"]
    cols_fuga_target = ["PENDIENTE_MEDIA", "CONTEO_PELIGROS"]
    cols_colineales = ["T_HOMBRES", "T_MUJERES"]

    cols_prohibidas = (
        cols_cero_constantes + cols_id_geom_meta + cols_coordenadas + cols_fuga_target + cols_colineales
    )
    cols_a_eliminar = [c for c in cols_prohibidas if c in df.columns]

    X = df.drop(columns=[target_col] + cols_a_eliminar, errors="ignore")
    X = X.select_dtypes(include=[np.number]).copy()

    # Eliminar defensivamente cualquier columna con varianza cero residual
    cols_var_cero = [c for c in X.columns if X[c].nunique(dropna=False) <= 1]
    if cols_var_cero:
        warn(f"Columnas residuales de varianza cero eliminadas: {cols_var_cero}")
        X = X.drop(columns=cols_var_cero)
        cols_a_eliminar.extend(cols_var_cero)

    # Asegurar orden canónico de features y verificar contrato estricto
    assert not any(c in X.columns for c in cols_prohibidas), "Quedaron columnas prohibidas en X."
    assert set(X.columns) == set(FEATURES_ESPERADAS), (
        f"Las columnas finales {list(X.columns)} no coinciden con {FEATURES_ESPERADAS}"
    )
    X = X[FEATURES_ESPERADAS].copy()
    assert X.isna().sum().sum() == 0, "Existen valores nulos en X."

    ok(f"Columnas excluidas ({len(cols_a_eliminar)}): {cols_a_eliminar}")
    ok(f"Variables predictoras finales en X ({X.shape[1]}): {list(X.columns)}")

    return df, X, y, spatial_blocks, cols_a_eliminar


# ══════════════════════════════════════════════════════════════════
#  2. DIVISIÓN ESTRATIFICADA (80/20) SIN SMOTE PREVIO
# ══════════════════════════════════════════════════════════════════
def dividir_datos(X, y):
    sep("2. DIVISIÓN ESTRATIFICADA (80/20) — SIN SMOTE PREVIO")

    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=0.20, random_state=RANDOM_STATE, stratify=y
    )

    c_tr = y_train.value_counts().to_dict()
    c_te = y_test.value_counts().to_dict()
    ok(f"Train: {X_train.shape[0]} filas | Clase 0={c_tr.get(0, 0)} | Clase 1={c_tr.get(1, 0)} ({c_tr.get(1, 0)/len(y_train):.3%})")
    ok(f"Test : {X_test.shape[0]} filas | Clase 0={c_te.get(0, 0)} | Clase 1={c_te.get(1, 0)} ({c_te.get(1, 0)/len(y_test):.3%})")

    return X_train, X_test, y_train, y_test


# ══════════════════════════════════════════════════════════════════
#  3. OPTIMIZACIÓN DE HIPERPARÁMETROS CON IMBLEARN PIPELINE
# ══════════════════════════════════════════════════════════════════
def entrenar_modelos_optimizado(X_train, y_train):
    sep("3. TUNING DE HIPERPARÁMETROS (SMOTE DENTRO DE PIPELINE)")
    info("Ejecutando RandomizedSearchCV (n_iter=10, scoring='f1', cv=3) con SMOTE por fold...")

    cv_inner = StratifiedKFold(n_splits=3, shuffle=True, random_state=RANDOM_STATE)

    modelos_tuning = {
        "Random Forest Optimizado": (
            ImbPipeline([
                ("smote", SMOTE(random_state=RANDOM_STATE)),
                ("clf", RandomForestClassifier(random_state=RANDOM_STATE, n_jobs=-1)),
            ]),
            {
                "clf__n_estimators": [80, 120, 160],
                "clf__max_depth": [6, 8, 10, 12],
                "clf__min_samples_split": [5, 10, 20],
                "clf__min_samples_leaf": [5, 10, 20],
                "clf__class_weight": ["balanced", "balanced_subsample", None],
            },
            10,
            1,
        ),
        "Gradient Boosting Optimizado": (
            ImbPipeline([
                ("smote", SMOTE(random_state=RANDOM_STATE)),
                ("clf", GradientBoostingClassifier(random_state=RANDOM_STATE, subsample=0.7)),
            ]),
            {
                "clf__n_estimators": [50, 80],
                "clf__learning_rate": [0.05, 0.1],
                "clf__max_depth": [3, 4],
                "clf__min_samples_split": [10, 20],
            },
            4,
            -1,
        ),
        "XGBoost Optimizado": (
            ImbPipeline([
                ("smote", SMOTE(random_state=RANDOM_STATE)),
                (
                    "clf",
                    XGBClassifier(
                        random_state=RANDOM_STATE,
                        eval_metric="logloss",
                        tree_method="hist",
                        n_jobs=-1,
                    ),
                ),
            ]),
            {
                "clf__n_estimators": [80, 120, 160],
                "clf__max_depth": [3, 5, 7],
                "clf__learning_rate": [0.03, 0.05, 0.1],
                "clf__subsample": [0.7, 0.8, 0.9],
                "clf__colsample_bytree": [0.7, 0.8, 1.0],
            },
            10,
            1,
        ),
    }

    modelos = {}
    info_tuning = {}

    for nombre, (pipe, param_dist, n_iter, search_n_jobs) in modelos_tuning.items():
        info(f"Optimizando {nombre} (n_iter={n_iter}, search_n_jobs={search_n_jobs})...")
        search = RandomizedSearchCV(
            estimator=pipe,
            param_distributions=param_dist,
            n_iter=n_iter,
            scoring="f1",
            cv=cv_inner,
            random_state=RANDOM_STATE,
            n_jobs=search_n_jobs,
            verbose=1,
        )
        search.fit(X_train, y_train)
        modelos[nombre] = search.best_estimator_
        info_tuning[nombre] = {
            "best_cv_f1": float(search.best_score_),
            "best_params": _to_native(search.best_params_),
        }
        ok(f"{nombre} optimizado | F1 CV interno: {search.best_score_:.4f} | Params: {info_tuning[nombre]['best_params']}")

    # Baseline lineal con StandardScaler + SMOTE encapsulados
    info("Entrenando Regresion Logistica (Baseline con StandardScaler + SMOTE)...")
    lr_pipe = ImbPipeline([
        ("scaler", StandardScaler()),
        ("smote", SMOTE(random_state=RANDOM_STATE)),
        ("clf", LogisticRegression(max_iter=1000, random_state=RANDOM_STATE, solver="lbfgs")),
    ])
    lr_pipe.fit(X_train, y_train)
    modelos["Regresion Logistica"] = lr_pipe
    info_tuning["Regresion Logistica"] = {
        "best_cv_f1": None,
        "best_params": {
            "scaler": "StandardScaler",
            "smote__random_state": RANDOM_STATE,
            "clf__max_iter": 1000,
            "clf__solver": "lbfgs",
        },
    }
    ok("Regresion Logistica entrenada.")

    return modelos, info_tuning


# ══════════════════════════════════════════════════════════════════
#  4. MÉTRICAS, MATRICES DE CONFUSIÓN Y BARRIDO DE UMBRALES
# ══════════════════════════════════════════════════════════════════
def _calcular_metricas(y_true, probs, umbral):
    y_pred = (probs >= umbral).astype(int)
    tn, fp, fn, tp = confusion_matrix(y_true, y_pred, labels=[0, 1]).ravel()
    precision = float(precision_score(y_true, y_pred, zero_division=0))
    recall = float(recall_score(y_true, y_pred, zero_division=0))
    f1 = float(f1_score(y_true, y_pred, zero_division=0))
    kappa = float(cohen_kappa_score(y_true, y_pred))
    if np.isnan(kappa):
        kappa = 0.0
    acc = float(accuracy_score(y_true, y_pred))
    n_clases = len(np.unique(y_true))
    roc_auc = float(roc_auc_score(y_true, probs)) if n_clases > 1 else 0.0
    pr_auc = float(average_precision_score(y_true, probs)) if n_clases > 1 else 0.0
    return {
        "Precision": precision,
        "Recall": recall,
        "F1-Score": f1,
        "Kappa": kappa,
        "ROC-AUC": roc_auc,
        "PR-AUC": pr_auc,
        "Accuracy": acc,
        "TN": int(tn),
        "FP": int(fp),
        "FN": int(fn),
        "TP": int(tp),
    }


def _guardar_matriz_comparativa(nombre, row_50, row_70):
    fig, axes = plt.subplots(1, 2, figsize=(11, 4.5))
    cmap = (
        "Blues" if "Forest" in nombre
        else ("Oranges" if "Gradient" in nombre else ("Purples" if "XGBoost" in nombre else "Greens"))
    )

    for ax, row, titulo in [
        (axes[0], row_50, f"Umbral Estándar (50%)\nFalsas Alarmas (FP): {int(row_50['FP'])}"),
        (axes[1], row_70, f"Umbral Estricto (70%)\nFalsas Alarmas (FP): {int(row_70['FP'])}"),
    ]:
        cm = np.array([[int(row["TN"]), int(row["FP"])], [int(row["FN"]), int(row["TP"])]])
        sns.heatmap(
            cm, annot=True, fmt="d", cmap=cmap, cbar=False, ax=ax,
            linewidths=1.5, linecolor="white", annot_kws={"size": 13, "weight": "bold"},
        )
        ax.set_title(titulo, fontsize=11, fontweight="bold", pad=10)
        ax.set_xlabel("Predicción del Modelo")
        ax.set_ylabel("Valor Real (RIESGO_ALTO)")
        ax.set_xticklabels(["Bajo (0)", "Alto (1)"])
        ax.set_yticklabels(["Bajo (0)", "Alto (1)"], rotation=0)

    reduccion = int(row_50["FP"]) - int(row_70["FP"])
    pct_red = (reduccion / row_50["FP"] * 100) if row_50["FP"] > 0 else 0.0
    fig.suptitle(
        f"{nombre} - Contraste de Umbrales (Reducción de FP: -{reduccion} | -{pct_red:.1f}%)",
        fontsize=12, fontweight="bold", y=1.05,
    )
    plt.tight_layout()
    filename = f"03_confusion_matrix_compare_{nombre.lower().replace(' ', '_')}.png"
    fig.savefig(os.path.join(RUTA_GRAFICOS, filename), dpi=150, bbox_inches="tight")
    plt.close(fig)
    ok(f"Matriz comparativa guardada: graficos/{filename}")


def evaluar_modelos_test(modelos, X_test, y_test):
    sep("4. EVALUACIÓN EN TEST SET (UMBRAL 0.50 VS 0.70)")

    probs_por_modelo = {nombre: m.predict_proba(X_test)[:, 1] for nombre, m in modelos.items()}
    filas = []

    for nombre, probs in probs_por_modelo.items():
        for umbral in [0.50, UMBRAL_OPERATIVO]:
            m = _calcular_metricas(y_test, probs, umbral)
            filas.append({"Modelo": nombre, "Umbral": umbral, **m})

    cols = [
        "Modelo", "Umbral", "Precision", "Recall", "F1-Score", "Kappa",
        "ROC-AUC", "PR-AUC", "Accuracy", "TN", "FP", "FN", "TP",
    ]
    df_metrics = pd.DataFrame(filas)[cols]
    ruta_csv = os.path.join(RUTA_OUTPUTS, "metricas_comparativas_modelos.csv")
    df_metrics.to_csv(ruta_csv, index=False, encoding="utf-8-sig")
    ok(f"Métricas comparativas exportadas: {ruta_csv}")

    print("\n" + "=" * 102)
    print(f"{'Modelo':<29} | {'Umbr.':<5} | {'Prec.':<7} | {'Recall':<7} | {'F1':<7} | {'Kappa':<6} | {'ROC-AUC':<7} | {'FP':<6} | {'TP':<5}")
    print("=" * 102)
    for r in df_metrics.itertuples(index=False):
        print(
            f"{r.Modelo:<29} | {r.Umbral:<5.2f} | {r.Precision:<7.2%} | {r.Recall:<7.2%} | "
            f"{r[4]:<7.2%} | {r.Kappa:<6.3f} | {r[6]:<7.4f} | {r.FP:<6d} | {r.TP:<5d}"
        )
    print("=" * 102)

    for nombre in modelos:
        row_50 = df_metrics[(df_metrics["Modelo"] == nombre) & (df_metrics["Umbral"] == 0.50)].iloc[0]
        row_70 = df_metrics[(df_metrics["Modelo"] == nombre) & (df_metrics["Umbral"] == UMBRAL_OPERATIVO)].iloc[0]
        _guardar_matriz_comparativa(nombre, row_50, row_70)

    best_row = (
        df_metrics[df_metrics["Umbral"] == UMBRAL_OPERATIVO]
        .sort_values(by=["F1-Score", "ROC-AUC"], ascending=[False, False])
        .iloc[0]
    )
    best_model_name = str(best_row["Modelo"])
    ok(
        f"Modelo ganador a umbral {UMBRAL_OPERATIVO:.2f}: {best_model_name} "
        f"(F1={best_row['F1-Score']:.4f}, ROC-AUC={best_row['ROC-AUC']:.4f})"
    )

    return df_metrics, probs_por_modelo, best_model_name


def ejecutar_barrido_umbrales(probs_por_modelo, y_test, best_model_name):
    sep("5. BARRIDO SISTEMÁTICO DE UMBRALES [0.50 - 0.90]")

    filas = []
    for nombre, probs in probs_por_modelo.items():
        for umbral in UMBRALES_BARRIDO:
            m = _calcular_metricas(y_test, probs, umbral)
            filas.append({
                "Modelo": nombre,
                "Es_Ganador": nombre == best_model_name,
                "Umbral": umbral,
                "TP": m["TP"],
                "FP": m["FP"],
                "FN": m["FN"],
                "TN": m["TN"],
                "Precision": m["Precision"],
                "Recall": m["Recall"],
                "F1-Score": m["F1-Score"],
                "Kappa": m["Kappa"],
                "Alertas_Positivas": m["TP"] + m["FP"],
            })

    df_barrido = pd.DataFrame(filas)
    ruta_barrido = os.path.join(RUTA_OUTPUTS, "barrido_umbrales_sjl.csv")
    df_barrido.to_csv(ruta_barrido, index=False, encoding="utf-8-sig")
    ok(f"Barrido de umbrales exportado: {ruta_barrido}")

    # Gráfico 05: Curvas Precision-Recall y trade-off de umbrales del ganador
    fig, axes = plt.subplots(1, 2, figsize=(13, 5.2))

    colores = {
        "Random Forest Optimizado": "#1f4e78",
        "Gradient Boosting Optimizado": "#c55a11",
        "XGBoost Optimizado": "#7030a0",
        "Regresion Logistica": "#548235",
    }

    for nombre, probs in probs_por_modelo.items():
        prec_curve, rec_curve, _ = precision_recall_curve(y_test, probs)
        ap = average_precision_score(y_test, probs)
        lw = 2.4 if nombre == best_model_name else 1.5
        ls = "-" if nombre == best_model_name else "--"
        axes[0].plot(
            rec_curve, prec_curve,
            label=f"{nombre} (AP={ap:.3f})",
            color=colores.get(nombre, "#333333"),
            linewidth=lw, linestyle=ls,
        )

    df_gan = df_barrido[df_barrido["Modelo"] == best_model_name]
    for u, marker, label_u in [(0.50, "o", "Ganador p=0.50"), (0.70, "D", "Ganador p=0.70")]:
        pt = df_gan[df_gan["Umbral"] == u].iloc[0]
        axes[0].scatter(pt["Recall"], pt["Precision"], s=70, zorder=5, marker=marker, color="#c00000", label=label_u)

    axes[0].set_title("Curva Precision-Recall (Test Set)", fontsize=11.5, fontweight="bold")
    axes[0].set_xlabel("Recall")
    axes[0].set_ylabel("Precision")
    axes[0].set_xlim(0.0, 1.02)
    axes[0].set_ylim(0.0, 1.02)
    axes[0].grid(True, linestyle="--", alpha=0.35)
    axes[0].legend(loc="upper right", fontsize=8.5)

    for metrica, color in [
        ("Precision", "#1f4e78"),
        ("Recall", "#c55a11"),
        ("F1-Score", "#2e75b6"),
        ("Kappa", "#548235"),
    ]:
        axes[1].plot(df_gan["Umbral"], df_gan[metrica], marker="o", linewidth=2, label=metrica, color=color)

    axes[1].axvline(UMBRAL_OPERATIVO, color="#c00000", linestyle="--", linewidth=1.6, label="Umbral p=0.70")
    axes[1].set_title(f"Trade-off de Umbrales — {best_model_name}", fontsize=11.5, fontweight="bold")
    axes[1].set_xlabel("Umbral de Probabilidad (p)")
    axes[1].set_ylabel("Valor de Métrica")
    axes[1].set_xticks(UMBRALES_BARRIDO)
    axes[1].set_ylim(-0.02, 1.02)
    axes[1].grid(True, linestyle="--", alpha=0.35)
    axes[1].legend(loc="best", fontsize=8.5)

    plt.suptitle(f"Análisis de Calibración de Umbrales — Piloto {DISTRITO_PILOTO}", fontsize=13, fontweight="bold", y=1.02)
    plt.tight_layout()
    ruta_curva = os.path.join(RUTA_GRAFICOS, "05_curva_umbrales.png")
    fig.savefig(ruta_curva, dpi=150, bbox_inches="tight")
    plt.close(fig)
    ok("Gráfico de curvas y trade-off guardado: graficos/05_curva_umbrales.png")

    return df_barrido


def visualizar_explicabilidad_rf(mejor_rf_pipeline, feature_names):
    sep("6. EXPLICABILIDAD: IMPORTANCIA DE VARIABLES (SIN LEAKAGE)")

    importances = mejor_rf_pipeline.named_steps["clf"].feature_importances_
    df_importance = pd.DataFrame({
        "Caracteristica": list(feature_names),
        "Importancia": importances,
    }).sort_values(by="Importancia", ascending=False).reset_index(drop=True)

    for r in df_importance.itertuples(index=False):
        print(f"    - {r.Caracteristica}: {r.Importancia:.4f}")

    fig, ax = plt.subplots(figsize=(9.5, 5.2))
    sns.barplot(
        x="Importancia", y="Caracteristica", hue="Caracteristica",
        data=df_importance, palette="Blues_r", legend=False,
        ax=ax, edgecolor="navy", linewidth=0.8,
    )
    for p in ax.patches:
        width = p.get_width()
        ax.text(
            width + 0.004, p.get_y() + p.get_height() / 2,
            f"{width:.2%}", ha="left", va="center", fontsize=9.5, fontweight="semibold",
        )

    ax.set_title("Explicabilidad (Limpia): Importancia de Variables en Random Forest", fontsize=12, fontweight="bold", pad=14)
    ax.set_xlabel("Importancia Relativa (Gini Importance)")
    ax.set_ylabel("Variables Predictoras")
    ax.set_xlim(0, df_importance["Importancia"].max() * 1.18)
    plt.tight_layout()

    ruta = os.path.join(RUTA_GRAFICOS, "04_feature_importance_rf.png")
    fig.savefig(ruta, dpi=150, bbox_inches="tight")
    plt.close(fig)
    ok("Gráfico limpio guardado: graficos/04_feature_importance_rf.png")


# ══════════════════════════════════════════════════════════════════
#  5. SERIALIZACIÓN DE MODELO Y METADATOS EN models/
# ══════════════════════════════════════════════════════════════════
def serializar_artefactos_modelo(best_model_name, mejor_modelo, info_tuning, df_metrics, feature_names, cols_excluidas):
    sep("7. SERIALIZACIÓN DE ARTEFACTOS DEL MODELO")

    ruta_joblib = os.path.join(RUTA_MODELS, "modelo_ganador.joblib")
    joblib.dump(mejor_modelo, ruta_joblib)
    ok(f"Modelo ganador serializado en: {ruta_joblib}")

    row_ganador = df_metrics[
        (df_metrics["Modelo"] == best_model_name) & (df_metrics["Umbral"] == UMBRAL_OPERATIVO)
    ].iloc[0].to_dict()

    best_params_payload = {
        "modelo_ganador": best_model_name,
        "criterio_seleccion": "Mayor F1-Score en test set a umbral p >= 0.70 (desempate por ROC-AUC)",
        "umbral_operativo": UMBRAL_OPERATIVO,
        "metricas_ganador_test_070": _to_native(row_ganador),
        "mejores_hiperparametros_ganador": _to_native(info_tuning[best_model_name]["best_params"]),
        "resumen_tuning_modelos": _to_native(info_tuning),
    }
    ruta_params = os.path.join(RUTA_MODELS, "best_params.json")
    with open(ruta_params, "w", encoding="utf-8") as f:
        json.dump(best_params_payload, f, indent=2, ensure_ascii=False)
    ok(f"Hiperparámetros exportados en: {ruta_params}")

    features_payload = {
        "target": "RIESGO_ALTO",
        "n_features": len(feature_names),
        "features": list(feature_names),
        "umbral_operativo": UMBRAL_OPERATIVO,
        "columnas_excluidas": sorted(cols_excluidas),
    }
    ruta_features = os.path.join(RUTA_MODELS, "features_modelo.json")
    with open(ruta_features, "w", encoding="utf-8") as f:
        json.dump(features_payload, f, indent=2, ensure_ascii=False)
    ok(f"Contrato de features exportado en: {ruta_features}")


# ══════════════════════════════════════════════════════════════════
#  6. VALIDACIÓN CRUZADA ESPACIAL POR BLOQUES (SPATIAL BLOCK CV)
# ══════════════════════════════════════════════════════════════════
def _evaluar_fold(modelo, X, y, tr_idx, va_idx, fold_idx):
    est = clone(modelo)
    est.fit(X.iloc[tr_idx], y.iloc[tr_idx])
    probs = est.predict_proba(X.iloc[va_idx])[:, 1]
    y_val = y.iloc[va_idx]
    m50 = _calcular_metricas(y_val, probs, 0.50)
    m70 = _calcular_metricas(y_val, probs, UMBRAL_OPERATIVO)
    return fold_idx, len(va_idx), m50, m70


def evaluar_spatial_block_cv(modelos, X, y, spatial_blocks):
    sep("8. EVALUACIÓN COMPARATIVA: RANDOM CV VS SPATIAL BLOCK CV (K=5)")

    esquemas = [
        ("Random_Stratified_CV_5Fold", StratifiedKFold(n_splits=5, shuffle=True, random_state=RANDOM_STATE), None),
        ("Spatial_Block_CV_5Fold", StratifiedGroupKFold(n_splits=5), spatial_blocks),
    ]

    registros = []
    for nombre, modelo in modelos.items():
        for esquema_nombre, splitter, groups in esquemas:
            info(f"Evaluando {nombre} en {esquema_nombre}...")
            splits = list(splitter.split(X, y, groups=groups))
            if nombre in ("Gradient Boosting Optimizado", "Regresion Logistica"):
                fold_results = Parallel(n_jobs=5)(
                    delayed(_evaluar_fold)(modelo, X, y, tr_idx, va_idx, fold_idx)
                    for fold_idx, (tr_idx, va_idx) in enumerate(splits)
                )
            else:
                fold_results = [
                    _evaluar_fold(modelo, X, y, tr_idx, va_idx, fold_idx)
                    for fold_idx, (tr_idx, va_idx) in enumerate(splits)
                ]

            total_val = sum(item[1] for item in fold_results)
            assert total_val == len(y), f"Cobertura OOF incompleta: {total_val} != {len(y)}"

            for umbral, idx_m in [(0.50, 2), (UMBRAL_OPERATIVO, 3)]:
                ms = [item[idx_m] for item in fold_results]
                registros.append({
                    "Modelo": nombre,
                    "Esquema_CV": esquema_nombre,
                    "Umbral": umbral,
                    "Precision_Mean": float(np.mean([m["Precision"] for m in ms])),
                    "Precision_Std": float(np.std([m["Precision"] for m in ms], ddof=1)),
                    "Recall_Mean": float(np.mean([m["Recall"] for m in ms])),
                    "Recall_Std": float(np.std([m["Recall"] for m in ms], ddof=1)),
                    "F1_Mean": float(np.mean([m["F1-Score"] for m in ms])),
                    "F1_Std": float(np.std([m["F1-Score"] for m in ms], ddof=1)),
                    "Kappa_Mean": float(np.mean([m["Kappa"] for m in ms])),
                    "Kappa_Std": float(np.std([m["Kappa"] for m in ms], ddof=1)),
                    "ROC_AUC_Mean": float(np.mean([m["ROC-AUC"] for m in ms])),
                    "ROC_AUC_Std": float(np.std([m["ROC-AUC"] for m in ms], ddof=1)),
                    "PR_AUC_Mean": float(np.mean([m["PR-AUC"] for m in ms])),
                    "PR_AUC_Std": float(np.std([m["PR-AUC"] for m in ms], ddof=1)),
                    "TN_OOF": int(sum(m["TN"] for m in ms)),
                    "FP_OOF": int(sum(m["FP"] for m in ms)),
                    "FN_OOF": int(sum(m["FN"] for m in ms)),
                    "TP_OOF": int(sum(m["TP"] for m in ms)),
                })

    df_cv = pd.DataFrame(registros)
    ruta_cv = os.path.join(RUTA_OUTPUTS, "metricas_spatial_cv.csv")
    df_cv.to_csv(ruta_cv, index=False, encoding="utf-8-sig")
    ok(f"Resultados de Spatial Block CV exportados: {ruta_cv}")

    print("\n" + "=" * 98)
    print(f"{'Modelo':<29} | {'Umbr.':<5} | {'F1 Random CV':<14} | {'F1 Spatial CV':<14} | {'ΔF1 (Espacial)':<14} | {'AUC Spatial':<11}")
    print("=" * 98)
    for nombre in modelos:
        for umbral in [0.50, UMBRAL_OPERATIVO]:
            r_rnd = df_cv[(df_cv["Modelo"] == nombre) & (df_cv["Esquema_CV"] == "Random_Stratified_CV_5Fold") & (df_cv["Umbral"] == umbral)].iloc[0]
            r_spa = df_cv[(df_cv["Modelo"] == nombre) & (df_cv["Esquema_CV"] == "Spatial_Block_CV_5Fold") & (df_cv["Umbral"] == umbral)].iloc[0]
            delta_f1 = r_spa["F1_Mean"] - r_rnd["F1_Mean"]
            print(
                f"{nombre:<29} | {umbral:<5.2f} | "
                f"{r_rnd['F1_Mean']:.3f}±{r_rnd['F1_Std']:.3f}   | "
                f"{r_spa['F1_Mean']:.3f}±{r_spa['F1_Std']:.3f}   | "
                f"{delta_f1:+.4f}        | {r_spa['ROC_AUC_Mean']:.4f}"
            )
    print("=" * 98)

    return df_cv


# ══════════════════════════════════════════════════════════════════
#  7. EXPORTACIÓN DE RANKING TERRITORIAL MUNICIPAL
# ══════════════════════════════════════════════════════════════════
def exportar_ranking_priorizacion(mejor_modelo, df_original, X):
    sep("9. EXPORTACIÓN DE RANKING DE PRIORIZACIÓN TERRITORIAL")

    probs = mejor_modelo.predict_proba(X)[:, 1]
    ranking_df = pd.DataFrame({
        "Mz": df_original["Mz"],
        "Latitud": df_original["Latitud"],
        "Longitud": df_original["Longitud"],
        "PENDIENTE_MEDIA": df_original["PENDIENTE_MEDIA"],
        "DIST_CALLE": df_original["DIST_CALLE"],
        "DIST_COLEGIO": df_original["DIST_COLEGIO"],
        "DIST_COMISARIA": df_original["DIST_COMISARIA"],
        "DIST_TUBERIA_AGUA": df_original["DIST_TUBERIA_AGUA"],
        "PROB_RIESGO": probs,
        "RIESGO_UMBRAL_70": (probs >= UMBRAL_OPERATIVO).astype(int),
    })
    ranking_df = ranking_df.sort_values(
        by=["PROB_RIESGO", "PENDIENTE_MEDIA"], ascending=[False, False]
    ).reset_index(drop=True)
    ranking_df["RANKING_CRITICIDAD"] = ranking_df.index + 1

    ruta_priorizacion = os.path.join(RUTA_OUTPUTS, f"priorizacion_territorial_{DISTRITO_PILOTO.lower()}.csv")
    ranking_df.to_csv(ruta_priorizacion, index=False, encoding="utf-8-sig")
    ok(f"Ranking exportado: {ruta_priorizacion}")
    info(f"Total predios priorizados (p >= {UMBRAL_OPERATIVO:.2f}): {int(ranking_df['RIESGO_UMBRAL_70'].sum())}")


# ══════════════════════════════════════════════════════════════════
#  MAIN
# ══════════════════════════════════════════════════════════════════
def main():
    print("\n" + "=" * 72)
    print("  MODELADO PREDICTIVO LIMPIO — ZERO LEAKAGE, CALIBRACIÓN & SPATIAL CV")
    print(f"  Piloto: {DISTRITO_PILOTO} | Seed: {RANDOM_STATE} | Umbral operativo: {UMBRAL_OPERATIVO:.2f}")
    print("=" * 72 + "\n")

    df_original, X, y, spatial_blocks, cols_excluidas = cargar_y_preparar_datos()
    X_train, X_test, y_train, y_test = dividir_datos(X, y)
    modelos, info_tuning = entrenar_modelos_optimizado(X_train, y_train)

    df_metrics, probs_por_modelo, best_model_name = evaluar_modelos_test(modelos, X_test, y_test)
    ejecutar_barrido_umbrales(probs_por_modelo, y_test, best_model_name)

    if "Random Forest Optimizado" in modelos:
        visualizar_explicabilidad_rf(modelos["Random Forest Optimizado"], X.columns)

    mejor_modelo = modelos[best_model_name]
    serializar_artefactos_modelo(
        best_model_name, mejor_modelo, info_tuning, df_metrics, list(X.columns), cols_excluidas
    )

    evaluar_spatial_block_cv(modelos, X, y, spatial_blocks)
    exportar_ranking_priorizacion(mejor_modelo, df_original, X)

    sep("FASE 2 COMPLETADA EXITOSAMENTE")


if __name__ == "__main__":
    main()
