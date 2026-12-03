"""
api_sstd.py
-----------
Servicio Backend REST (FastAPI) para el SSTD Web Municipal de SJL.
Expone las métricas del modelo, capas contextuales, autocompletado territorial,
filtrado Min/Max multicriterio de predios críticos, ficha técnica con explicabilidad
local (XAI) y generación de hojas de ruta operativas en CSV y PDF (ReportLab).
"""

from contextlib import asynccontextmanager
import csv
from datetime import datetime
import io
import json
import os
from typing import Any, Literal, Optional
from xml.sax.saxutils import escape as xml_escape

from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, Field, model_validator
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import cm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIR_SSTD = os.path.join(BASE_DIR, "outputs", "sstd")
DIR_CAPAS = os.path.join(DIR_SSTD, "capas_contexto")

CAPAS_MAP = {
    "cenepred": os.path.join(DIR_CAPAS, "cenepred_peligros.geojson"),
    "comisarias": os.path.join(DIR_CAPAS, "comisarias.geojson"),
    "colegios": os.path.join(DIR_CAPAS, "colegios.geojson"),
    "sectores": os.path.join(DIR_CAPAS, "sectores_sjl.geojson"),
}

STATE: dict[str, Any] = {
    "metricas": {},
    "features": [],
    "by_id": {},
    "localidades": [],
    "capas": {},
}


def _error_payload(code: str, message: str, details: Any = None) -> dict[str, Any]:
    return {"error": {"code": code, "message": message, "details": details}}


def _normalizar_id_texto(raw_id: str) -> str:
    limpio = raw_id.strip()
    if limpio.endswith(".0"):
        limpio = limpio[:-2]
    return limpio


def _validar_rangos(
    min_prob: float,
    max_prob: float,
    min_pendiente: float,
    max_pendiente: Optional[float],
    min_dist_agua: Optional[float],
    max_dist_agua: Optional[float],
    min_dist_comisaria: Optional[float],
    max_dist_comisaria: Optional[float],
    min_pob: Optional[int],
    max_pob: Optional[int],
) -> None:
    pares = [
        ("Probabilidad", min_prob, max_prob),
        ("Pendiente", min_pendiente, max_pendiente),
        ("Distancia a agua", min_dist_agua, max_dist_agua),
        ("Distancia a comisaría", min_dist_comisaria, max_dist_comisaria),
        ("Población", min_pob, max_pob),
    ]
    for nombre, lo, hi in pares:
        if lo is not None and hi is not None and lo > hi:
            raise HTTPException(
                status_code=422,
                detail=f"Rango inválido en {nombre}: el mínimo ({lo}) no puede superar al máximo ({hi}).",
            )


def _cargar_artefactos_sstd() -> None:
    ruta_metricas = os.path.join(DIR_SSTD, "metricas_sstd.json")
    ruta_predios = os.path.join(DIR_SSTD, "predios_sjl_sstd.geojson")

    if not os.path.exists(ruta_metricas) or not os.path.exists(ruta_predios):
        raise FileNotFoundError(
            "Faltan artefactos SSTD. Ejecuta primero: python scripts/exportar_sstd.py"
        )

    with open(ruta_metricas, "r", encoding="utf-8") as f:
        STATE["metricas"] = json.load(f)

    with open(ruta_predios, "r", encoding="utf-8") as f:
        geojson_data = json.load(f)

    features = sorted(
        geojson_data.get("features", []),
        key=lambda ft: (
            -float(ft["properties"]["prob_riesgo"]),
            -float(ft["properties"]["pendiente_media"]),
            int(ft["properties"]["ranking_criticidad"]),
        ),
    )
    STATE["features"] = features
    STATE["by_id"] = {str(ft["properties"]["id_predio"]): ft for ft in features}

    # Indexar catálogo de localidades únicas para autocompletado instantáneo
    agrupado: dict[str, dict[str, Any]] = {}
    for ft in features:
        p = ft["properties"]
        nombre = str(p["nom_local"]).strip()
        if not nombre or nombre == "Sin denominación catastral":
            continue
        item = agrupado.get(nombre)
        if item is None:
            item = {
                "nombre": nombre,
                "sector": p["sector"],
                "total_predios": 0,
                "criticos_p70": 0,
                "sum_lat": 0.0,
                "sum_lng": 0.0,
            }
            agrupado[nombre] = item
        item["total_predios"] += 1
        if p["prob_riesgo"] >= 0.70:
            item["criticos_p70"] += 1
        item["sum_lat"] += float(p["latitud"])
        item["sum_lng"] += float(p["longitud"])

    localidades = [
        {
            "tipo": "localidad",
            "nombre": d["nombre"],
            "sector": d["sector"],
            "total_predios": d["total_predios"],
            "criticos_p70": d["criticos_p70"],
            "lat": round(d["sum_lat"] / d["total_predios"], 6),
            "lng": round(d["sum_lng"] / d["total_predios"], 6),
        }
        for d in agrupado.values()
    ]
    localidades.sort(key=lambda x: (-x["criticos_p70"], -x["total_predios"], x["nombre"]))
    STATE["localidades"] = localidades

    capas: dict[str, Any] = {}
    for nombre, path in CAPAS_MAP.items():
        if os.path.exists(path):
            with open(path, "r", encoding="utf-8") as f:
                capas[nombre] = json.load(f)
    STATE["capas"] = capas


@asynccontextmanager
async def lifespan(_app: FastAPI):
    _cargar_artefactos_sstd()
    yield


app = FastAPI(
    title="API SSTD Predicción de Riesgo de Invasiones — SJL",
    version="1.1.0",
    description="Servicio geoespacial y de soporte a la decisión municipal (FISI-UNMSM).",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(HTTPException)
async def http_exception_handler(_request: Request, exc: HTTPException):
    return JSONResponse(
        status_code=exc.status_code,
        content=_error_payload(f"HTTP_{exc.status_code}", str(exc.detail)),
    )


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(_request: Request, exc: RequestValidationError):
    return JSONResponse(
        status_code=422,
        content=_error_payload("VALIDATION_ERROR", "Parámetros de entrada inválidos.", exc.errors()),
    )


@app.exception_handler(Exception)
async def unhandled_exception_handler(_request: Request, _exc: Exception):
    return JSONResponse(
        status_code=500,
        content=_error_payload("INTERNAL_ERROR", "Error interno al procesar la solicitud."),
    )


class FiltrosPredios(BaseModel):
    min_prob: float = Field(default=0.70, ge=0.50, le=0.99)
    max_prob: float = Field(default=1.00, ge=0.50, le=1.00)
    min_pendiente: float = Field(default=0.0, ge=0.0, le=90.0)
    max_pendiente: Optional[float] = Field(default=None, ge=0.0, le=90.0)
    min_dist_agua: Optional[float] = Field(default=None, ge=0.0)
    max_dist_agua: Optional[float] = Field(default=None, gt=0.0)
    max_dist_calle: Optional[float] = Field(default=None, gt=0.0)
    min_dist_comisaria: Optional[float] = Field(default=None, ge=0.0)
    max_dist_comisaria: Optional[float] = Field(default=None, gt=0.0)
    min_pob: Optional[int] = Field(default=None, ge=0)
    max_pob: Optional[int] = Field(default=None, ge=0)
    sector: Optional[Literal["Sur", "Centro-Sur", "Centro", "Centro-Norte", "Norte"]] = None
    q: Optional[str] = Field(default=None, max_length=80)

    @model_validator(mode="after")
    def check_ranges(self):
        _validar_rangos(
            self.min_prob,
            self.max_prob,
            self.min_pendiente,
            self.max_pendiente,
            self.min_dist_agua,
            self.max_dist_agua,
            self.min_dist_comisaria,
            self.max_dist_comisaria,
            self.min_pob,
            self.max_pob,
        )
        return self


class RutaFiscalizacionRequest(BaseModel):
    predio_ids: Optional[list[str]] = Field(default=None, max_length=500)
    filtros: Optional[FiltrosPredios] = None
    max_items: int = Field(default=100, ge=1, le=500)
    formato: Literal["csv", "pdf"] = "csv"
    cuadrilla: str = Field(default="Cuadrilla Municipal SJL-01", min_length=2, max_length=80)


def _filtrar_features(
    min_prob: float = 0.70,
    max_prob: float = 1.00,
    min_pendiente: float = 0.0,
    max_pendiente: Optional[float] = None,
    min_dist_agua: Optional[float] = None,
    max_dist_agua: Optional[float] = None,
    max_dist_calle: Optional[float] = None,
    min_dist_comisaria: Optional[float] = None,
    max_dist_comisaria: Optional[float] = None,
    min_pob: Optional[int] = None,
    max_pob: Optional[int] = None,
    sector: Optional[str] = None,
    q: Optional[str] = None,
) -> list[dict[str, Any]]:
    q_norm = q.strip().lower() if q else None
    resultado = []
    for ft in STATE["features"]:
        p = ft["properties"]
        if p["prob_riesgo"] < min_prob or p["prob_riesgo"] > max_prob:
            continue
        if p["pendiente_media"] < min_pendiente:
            continue
        if max_pendiente is not None and p["pendiente_media"] > max_pendiente:
            continue
        if min_dist_agua is not None and p["dist_tuberia_agua"] < min_dist_agua:
            continue
        if max_dist_agua is not None and p["dist_tuberia_agua"] > max_dist_agua:
            continue
        if max_dist_calle is not None and p["dist_calle"] > max_dist_calle:
            continue
        if min_dist_comisaria is not None and p["dist_comisaria"] < min_dist_comisaria:
            continue
        if max_dist_comisaria is not None and p["dist_comisaria"] > max_dist_comisaria:
            continue
        if min_pob is not None and p["t_total"] < min_pob:
            continue
        if max_pob is not None and p["t_total"] > max_pob:
            continue
        if sector and p["sector"] != sector:
            continue
        if q_norm:
            if q_norm not in p["id_predio"].lower() and q_norm not in p["nom_local"].lower():
                continue
        resultado.append(ft)
    return resultado


def _construir_xai_predio(props: dict[str, Any]) -> list[dict[str, Any]]:
    stats = STATE["metricas"].get("estadisticas_distritales", {})
    campo_map = {
        "PENDIENTE_MEDIA": "pendiente_media",
        "DIST_HUAICO": "dist_huaico",
        "DIST_TUBERIA_AGUA": "dist_tuberia_agua",
        "DIST_CALLE": "dist_calle",
        "DIST_COLEGIO": "dist_colegio",
        "DIST_COMISARIA": "dist_comisaria",
        "T_TOTAL": "t_total",
    }
    comparacion = []
    for var_key, prop_key in campo_map.items():
        if var_key not in stats:
            continue
        st = stats[var_key]
        val = float(props.get(prop_key, 0.0))
        med = float(st.get("mediana", 0.0))
        media = float(st.get("media", 0.0))
        std = max(float(st.get("std", 1.0)), 1e-6)
        sign = 1.0 if st.get("direccion_riesgo") == "alto" else -1.0
        z_riesgo = sign * (val - med) / std
        diff_pct = ((val - med) / med * 100.0) if med > 0 else 0.0
        comparacion.append({
            "variable": var_key,
            "etiqueta": st.get("etiqueta", var_key),
            "unidad": st.get("unidad", "").strip(),
            "es_predictor_ml": bool(st.get("es_predictor_ml", True)),
            "direccion_riesgo": st.get("direccion_riesgo", "alto"),
            "valor_predio": round(val, 2),
            "mediana_distrital": round(med, 2),
            "media_distrital": round(media, 2),
            "diferencia_pct_mediana": round(diff_pct, 1),
            "z_score_riesgo": round(z_riesgo, 3),
        })
    comparacion.sort(key=lambda x: x["z_score_riesgo"], reverse=True)
    return comparacion


def _generar_csv_ruta(items: list[dict[str, Any]], cuadrilla: str) -> bytes:
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow([
        "PRIORIDAD_RUTA", "CUADRILLA", "ID_PREDIO", "LOCALIDAD_CATASTRAL", "MACROSECTOR",
        "PROB_RIESGO", "NIVEL_RIESGO", "RANKING_SJL", "PENDIENTE_GRADOS",
        "DIST_AGUA_M", "DIST_CALLE_M", "DIST_COMISARIA_M", "POB_MANZANA",
        "LATITUD_WGS84", "LONGITUD_WGS84", "UTM_18S_ESTE", "UTM_18S_NORTE",
        "FACTOR_PRINCIPAL", "JUSTIFICACION_TECNICA",
    ])
    for idx, ft in enumerate(items, start=1):
        p = ft["properties"]
        nivel_fmt = "Crítico" if p["nivel_riesgo"] == "Critico" else "Preventivo"
        writer.writerow([
            idx, cuadrilla, p["id_predio"], p["nom_local"], p["sector"],
            f"{p['prob_riesgo']:.4f}", nivel_fmt, p["ranking_criticidad"],
            f"{p['pendiente_media']:.2f}", f"{p['dist_tuberia_agua']:.2f}",
            f"{p['dist_calle']:.2f}", f"{p['dist_comisaria']:.2f}", p["t_total"],
            f"{p['latitud']:.6f}", f"{p['longitud']:.6f}",
            f"{p['utm_este']:.2f}", f"{p['utm_norte']:.2f}",
            p["factor_principal"], p["explicacion_local"],
        ])
    return buf.getvalue().encode("utf-8-sig")


def _generar_pdf_ruta(items: list[dict[str, Any]], cuadrilla: str) -> bytes:
    buf = io.BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=landscape(A4),
        leftMargin=1.2 * cm,
        rightMargin=1.2 * cm,
        topMargin=1.2 * cm,
        bottomMargin=1.2 * cm,
        title="Hoja de Ruta de Fiscalización SSTD - SJL",
    )
    styles = getSampleStyleSheet()
    cell_style = ParagraphStyle("Cell", parent=styles["Normal"], fontSize=7.5, leading=9.5)
    head_style = ParagraphStyle("Head", parent=styles["Normal"], fontSize=8, leading=10, textColor=colors.white)

    fecha_txt = datetime.now().strftime("%Y-%m-%d %H:%M")
    story = [
        Paragraph("<b>SSTD MUNICIPAL SJL — HOJA DE RUTA DE INSPECCIÓN PREVENTIVA</b>", styles["Title"]),
        Paragraph(
            f"<b>Cuadrilla:</b> {xml_escape(cuadrilla)} &nbsp;|&nbsp; <b>Emisión:</b> {fecha_txt} &nbsp;|&nbsp; "
            f"<b>Predios asignados:</b> {len(items)} &nbsp;|&nbsp; <b>Referencia:</b> WGS84 / UTM 18S",
            styles["Normal"],
        ),
        Spacer(1, 0.35 * cm),
    ]

    headers = [
        Paragraph(f"<b>{h}</b>", head_style)
        for h in [
            "#", "ID Predio", "Localidad / Sector", "Prob.", "Pend.",
            "Agua (m)", "UTM 18S (E, N) / WGS84", "Factor Principal y Justificación Técnica",
        ]
    ]
    rows = [headers]
    for idx, ft in enumerate(items, start=1):
        p = ft["properties"]
        nivel_fmt = "Crítico" if p["nivel_riesgo"] == "Critico" else "Preventivo"
        coords_txt = (
            f"E {p['utm_este']:.1f}, N {p['utm_norte']:.1f}<br/>"
            f"Lat: {p['latitud']:.5f}, Lon: {p['longitud']:.5f}"
        )
        just_txt = f"<b>{xml_escape(str(p['factor_principal']))}:</b> {xml_escape(str(p['explicacion_local']))}"
        rows.append([
            Paragraph(str(idx), cell_style),
            Paragraph(xml_escape(str(p["id_predio"])), cell_style),
            Paragraph(f"{xml_escape(str(p['nom_local']))}<br/><i>{xml_escape(str(p['sector']))}</i>", cell_style),
            Paragraph(f"{p['prob_riesgo']*100:.1f}%<br/>({nivel_fmt})", cell_style),
            Paragraph(f"{p['pendiente_media']:.1f}°", cell_style),
            Paragraph(f"{p['dist_tuberia_agua']:.0f} m", cell_style),
            Paragraph(coords_txt, cell_style),
            Paragraph(just_txt, cell_style),
        ])

    col_widths = [0.8 * cm, 1.8 * cm, 4.4 * cm, 1.9 * cm, 1.4 * cm, 1.6 * cm, 5.5 * cm, 9.8 * cm]
    table = Table(rows, colWidths=col_widths, repeatRows=1)
    table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0f172a")),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#f8fafc")]),
        ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#cbd5e1")),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("TOPPADDING", (0, 0), (-1, -1), 4),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
    ]))
    story.append(table)
    doc.build(story)
    return buf.getvalue()


@app.get("/api/health")
def health():
    return {
        "status": "ok",
        "predios_cargados": len(STATE["features"]),
        "localidades_indexadas": len(STATE["localidades"]),
        "capas_disponibles": list(STATE["capas"].keys()),
    }


@app.get("/api/resumen")
def obtener_resumen():
    return STATE["metricas"]


@app.get("/api/capas/{nombre}")
def obtener_capa(nombre: Literal["cenepred", "comisarias", "colegios", "sectores"]):
    if nombre not in STATE["capas"]:
        raise HTTPException(status_code=404, detail=f"Capa contextual '{nombre}' no disponible.")
    return STATE["capas"][nombre]


@app.get("/api/sugerencias")
def buscar_sugerencias(
    q: str = Query(default="", max_length=80),
    limit: int = Query(default=10, ge=1, le=20),
):
    q_clean = q.strip()
    if not q_clean:
        return {"modo": "localidad", "sugerencias": STATE["localidades"][:limit]}

    if q_clean[0].isdigit():
        prefijo = []
        contiene = []
        for ft in STATE["features"]:
            p = ft["properties"]
            pid = p["id_predio"]
            if pid.startswith(q_clean):
                prefijo.append(p)
            elif q_clean in pid:
                contiene.append(p)
            if len(prefijo) >= limit:
                break
        candidatos = (prefijo + contiene)[:limit]
        return {
            "modo": "predio",
            "sugerencias": [
                {
                    "tipo": "predio",
                    "id_predio": p["id_predio"],
                    "nom_local": p["nom_local"],
                    "sector": p["sector"],
                    "prob_riesgo": p["prob_riesgo"],
                    "pendiente_media": p["pendiente_media"],
                    "lat": p["latitud"],
                    "lng": p["longitud"],
                }
                for p in candidatos
            ],
        }

    q_lower = q_clean.lower()
    prefijo_loc = [loc for loc in STATE["localidades"] if loc["nombre"].lower().startswith(q_lower)]
    contiene_loc = [
        loc for loc in STATE["localidades"]
        if not loc["nombre"].lower().startswith(q_lower) and q_lower in loc["nombre"].lower()
    ]
    return {"modo": "localidad", "sugerencias": (prefijo_loc + contiene_loc)[:limit]}


@app.get("/api/predios")
def listar_predios(
    min_prob: float = Query(default=0.70, ge=0.50, le=0.99),
    max_prob: float = Query(default=1.00, ge=0.50, le=1.00),
    min_pendiente: float = Query(default=0.0, ge=0.0, le=90.0),
    max_pendiente: Optional[float] = Query(default=None, ge=0.0, le=90.0),
    min_dist_agua: Optional[float] = Query(default=None, ge=0.0),
    max_dist_agua: Optional[float] = Query(default=None, gt=0.0),
    max_dist_calle: Optional[float] = Query(default=None, gt=0.0),
    min_dist_comisaria: Optional[float] = Query(default=None, ge=0.0),
    max_dist_comisaria: Optional[float] = Query(default=None, gt=0.0),
    min_pob: Optional[int] = Query(default=None, ge=0),
    max_pob: Optional[int] = Query(default=None, ge=0),
    sector: Optional[Literal["Sur", "Centro-Sur", "Centro", "Centro-Norte", "Norte"]] = None,
    q: Optional[str] = Query(default=None, max_length=80),
    include_geometry: bool = Query(default=True),
    limit: int = Query(default=4000, ge=1, le=5000),
    offset: int = Query(default=0, ge=0),
):
    _validar_rangos(
        min_prob, max_prob, min_pendiente, max_pendiente,
        min_dist_agua, max_dist_agua, min_dist_comisaria, max_dist_comisaria,
        min_pob, max_pob,
    )
    filtrados = _filtrar_features(
        min_prob=min_prob,
        max_prob=max_prob,
        min_pendiente=min_pendiente,
        max_pendiente=max_pendiente,
        min_dist_agua=min_dist_agua,
        max_dist_agua=max_dist_agua,
        max_dist_calle=max_dist_calle,
        min_dist_comisaria=min_dist_comisaria,
        max_dist_comisaria=max_dist_comisaria,
        min_pob=min_pob,
        max_pob=max_pob,
        sector=sector,
        q=q,
    )
    total = len(filtrados)
    pagina = filtrados[offset : offset + limit]

    if not include_geometry:
        pagina = [
            {"type": "Feature", "geometry": None, "properties": ft["properties"]}
            for ft in pagina
        ]

    n_crit70 = sum(1 for ft in filtrados if ft["properties"]["prob_riesgo"] >= 0.70)
    pend_prom = (
        round(sum(ft["properties"]["pendiente_media"] for ft in filtrados) / total, 2)
        if total > 0 else 0.0
    )

    return {
        "total_filtrados": total,
        "limit": limit,
        "offset": offset,
        "filtros_aplicados": {
            "min_prob": min_prob,
            "max_prob": max_prob,
            "min_pendiente": min_pendiente,
            "max_pendiente": max_pendiente,
            "min_dist_agua": min_dist_agua,
            "max_dist_agua": max_dist_agua,
            "max_dist_calle": max_dist_calle,
            "min_dist_comisaria": min_dist_comisaria,
            "max_dist_comisaria": max_dist_comisaria,
            "min_pob": min_pob,
            "max_pob": max_pob,
            "sector": sector,
            "q": q,
        },
        "stats_seleccion": {
            "predios_criticos_p70": n_crit70,
            "predios_preventivos": total - n_crit70,
            "pendiente_media_prom": pend_prom,
        },
        "type": "FeatureCollection",
        "features": pagina,
    }


@app.get("/api/predios/{predio_id}")
def detalle_predio(predio_id: str):
    key = _normalizar_id_texto(predio_id)
    ft = STATE["by_id"].get(key)
    if ft is None:
        raise HTTPException(
            status_code=404,
            detail=f"Predio '{key}' no encontrado entre los lotes priorizados (p >= 0.50).",
        )
    return {
        "predio": ft["properties"],
        "geometry": ft["geometry"],
        "explicabilidad_local": _construir_xai_predio(ft["properties"]),
    }


@app.post("/api/reportes/ruta-fiscalizacion")
def generar_ruta_fiscalizacion(req: RutaFiscalizacionRequest):
    if req.predio_ids:
        items = []
        vistos = set()
        for raw_id in req.predio_ids:
            key = _normalizar_id_texto(raw_id)
            if key not in vistos and key in STATE["by_id"]:
                vistos.add(key)
                items.append(STATE["by_id"][key])
        items.sort(
            key=lambda ft: (
                -float(ft["properties"]["prob_riesgo"]),
                -float(ft["properties"]["pendiente_media"]),
                int(ft["properties"]["ranking_criticidad"]),
            )
        )
    else:
        flt = req.filtros or FiltrosPredios()
        items = _filtrar_features(
            min_prob=flt.min_prob,
            max_prob=flt.max_prob,
            min_pendiente=flt.min_pendiente,
            max_pendiente=flt.max_pendiente,
            min_dist_agua=flt.min_dist_agua,
            max_dist_agua=flt.max_dist_agua,
            max_dist_calle=flt.max_dist_calle,
            min_dist_comisaria=flt.min_dist_comisaria,
            max_dist_comisaria=flt.max_dist_comisaria,
            min_pob=flt.min_pob,
            max_pob=flt.max_pob,
            sector=flt.sector,
            q=flt.q,
        )

    items = items[: req.max_items]
    if not items:
        raise HTTPException(
            status_code=400,
            detail="No hay predios válidos para generar la hoja de ruta con los criterios enviados.",
        )

    stamp = datetime.now().strftime("%Y%m%d_%H%M")
    if req.formato == "pdf":
        contenido = _generar_pdf_ruta(items, req.cuadrilla)
        media_type = "application/pdf"
        filename = f"ruta_fiscalizacion_sjl_{stamp}.pdf"
    else:
        contenido = _generar_csv_ruta(items, req.cuadrilla)
        media_type = "text/csv; charset=utf-8"
        filename = f"ruta_fiscalizacion_sjl_{stamp}.csv"

    return StreamingResponse(
        io.BytesIO(contenido),
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
