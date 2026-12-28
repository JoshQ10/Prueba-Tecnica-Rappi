# Arquitectura y contrato del proyecto

Este documento es la **fuente de verdad** compartida entre la sesión de backend y la de frontend.
Cualquier cambio al contrato de la API se hace aquí primero (sesión orquestadora) y luego se implementa.

## 1. El dataset

Ubicación: `Archivo/*.csv` (201 archivos). Ignorar `Archivo/__MACOSX/`.

Formato **ancho** (una sola fila de datos por archivo):

| Columna | Valor |
|---|---|
| `Plot name` | siempre `NOW` |
| `metric (sf_metric)` | siempre `synthetic_monitoring_visible_stores` |
| `Value Prefix`, `Value Suffix` | vacíos |
| columnas 5..N | el **encabezado es el timestamp** (`Sun Feb 01 2026 06:59:40 GMT-0500 (hora estándar de Colombia)`), la celda es el número de tiendas visibles |

Hallazgos del perfilado:

- Muestreo cada **10 segundos**. 69.128 puntos en total, **67.141 únicos** (1.987 timestamps repetidos entre archivos, todos con el mismo valor → deduplicar sin conflicto).
- Rango: **2026-02-01 06:11:20 → 2026-02-11 15:00:00** (hora Colombia, UTC-5).
- Valores entre 0 y ~6,2 M. Hay caídas fuertes (p. ej. ~40 k a las 07:53 del 7 feb).
- **17 huecos** > 10 s. Se repite un hueco nocturno aproximado **00:06 → 06:11** casi todos los días (ventana sin monitoreo), más huecos cortos de 5-9 min.
- El encabezado tiene problemas de encoding (`estÃ¡ndar`): parsear sólo los primeros 24 caracteres (`%a %b %d %Y %H:%M:%S`) y asignar zona `America/Bogota`.

### Modelo normalizado (salida del ETL)

| campo | tipo | nota |
|---|---|---|
| `timestamp` | datetime tz-aware (America/Bogota) | único, ordenado |
| `visible_stores` | int | |

### Definiciones de negocio (usarlas igual en dashboard y chatbot)

- **Incidente / caída**: periodo continuo en que `visible_stores` cae por debajo de `(1 - drop_threshold) × mediana móvil de 30 min` (default `drop_threshold = 0.5`) durante al menos `min_duration_s` (default 60 s). Se reporta inicio, fin, duración, valor mínimo, valor de referencia y % de caída.
- **Hueco de datos (gap)**: dos muestras consecutivas separadas más de 60 s. No es incidente, es ausencia de monitoreo; se muestra aparte.
- **Disponibilidad (%)**: `1 - (segundos en incidente / segundos con datos)` en el rango filtrado.
- Todas las fechas en la API viajan en **ISO 8601 con offset** (`2026-02-01T06:11:20-05:00`).

### Resultados con los parámetros por defecto (calculados por el backend)

- **10 incidentes.** 9 son la caída nocturna (~00:03, > 98 %, ~3 min) justo antes del hueco de monitoreo 00:06–06:11.
- **Único incidente diurno:** 10 feb 15:29–15:42, caída del 71 %, 13,5 min.
- **Disponibilidad global:** 99,63 %. **Cobertura diaria** ≈ 74 % por el hueco nocturno.

## 2. Stack y justificación

### Backend (`backend/`)

| Herramienta | Por qué |
|---|---|
| **Python 3.12 + FastAPI** | Requisito. Tipado con Pydantic, async, y genera **Swagger (`/docs`) y ReDoc (`/redoc`) automáticamente** desde los modelos, así la documentación de endpoints nunca se desincroniza del código. |
| **Pydantic v2 + pydantic-settings** | Validación de entrada/salida y configuración por variables de entorno (lo que Azure App Settings inyecta). |
| **pandas** | El dataset cabe en memoria (~67 k filas); pandas resuelve parseo, deduplicación, `resample` por intervalo y ventanas móviles para detectar incidentes en pocas líneas. No justifica una base de datos. |
| **Parquet (pyarrow)** | El ETL convierte los 201 CSV a un único `backend/data/availability.parquet` (< 1 MB). Arranque rápido y el artefacto viaja con el despliegue (Azure no ve `Archivo/` si se despliega sólo `backend/`). |
| **LLM con tool use: Grok (xAI, por defecto) o Claude (Anthropic)** | El chatbot **no** inventa números: el LLM recibe herramientas que llaman a las mismas funciones de `services/analytics.py` que usa el dashboard (resumen, serie, incidentes, comparación de días). Es más seguro y preciso que text-to-SQL o meter el CSV entero en el prompt. El proveedor se elige con `LLM_PROVIDER`: `grok` usa el SDK `openai` contra la API de xAI, que es compatible con OpenAI, y `anthropic` usa el SDK de Claude. Las herramientas y la lógica del bucle son las mismas; sólo cambia el adaptador. |
| **pytest + httpx (TestClient) + pytest-cov** | Pruebas unitarias de ETL/analítica y pruebas de endpoints; el LLM se **mockea** para que los tests no dependan de red ni de API key. |
| **ruff** | Lint + formato en una sola herramienta rápida. |
| **gunicorn + uvicorn workers** | Servidor de producción estándar en Azure App Service Linux. |

### Frontend (`frontend/`)

| Herramienta | Por qué |
|---|---|
| **React 18 + Vite + TypeScript** | SPA estática que Vercel despliega sin configuración; TS evita errores al consumir el contrato de la API. |
| **Apache ECharts (`echarts-for-react`)** | Soporta nativamente zoom/brush sobre series largas (`dataZoom`), **heatmap** día×hora y marcas de área para incidentes; Recharts no trae heatmap y rinde peor con miles de puntos. |
| **TanStack Query** | Caché, estados de carga/error y re-fetch automático al cambiar filtros, sin escribir ese boilerplate. |
| **Tailwind CSS** | Estilos rápidos y consistentes; fácil aplicar la paleta Rappi (naranja `#FF441F`). |
| **date-fns / date-fns-tz** | Formateo de fechas en hora Colombia. |
| **Vitest + React Testing Library** | Pruebas unitarias de componentes y utilidades, mismo pipeline que Vite. |

## 3. Estructura del monorepo

```
Prueba-Tecnica-Rappi/
├── Archivo/                  # CSV originales (no tocar)
├── docs/ARQUITECTURA.md      # este archivo
├── backend/
│   ├── app/
│   │   ├── main.py           # crea FastAPI, CORS, routers, carga dataset en lifespan
│   │   ├── config.py         # Settings (pydantic-settings)
│   │   ├── api/v1/           # routers: health, data, metrics, incidents, chat
│   │   ├── schemas/          # modelos Pydantic de request/response
│   │   ├── services/
│   │   │   ├── etl.py        # CSV -> DataFrame normalizado -> parquet
│   │   │   ├── analytics.py  # funciones puras: summary, timeseries, incidents, ...
│   │   │   └── chat.py       # orquestación LLM + tools (llama a analytics)
│   │   └── repository.py     # acceso al DataFrame cargado
│   ├── data/availability.parquet
│   ├── scripts/build_dataset.py
│   ├── tests/
│   ├── requirements.txt / requirements-dev.txt
│   ├── .env.example
│   └── startup.sh            # comando de arranque para Azure
└── frontend/
    ├── src/{api,components,pages,hooks,types}
    ├── .env.example          # VITE_API_BASE_URL
    └── vercel.json
```

## 4. Contrato de la API (`/api/v1`)

Parámetros comunes de filtro (query): `start`, `end` (ISO 8601, opcionales; por defecto todo el rango).
Errores: `{ "detail": "mensaje" }` con 400/422/404/500.

### `GET /api/v1/health`
```json
{ "status": "ok", "dataset_loaded": true, "rows": 67141 }
```

### `GET /api/v1/data/range`
```json
{ "start": "2026-02-01T06:11:20-05:00", "end": "2026-02-11T15:00:00-05:00", "rows": 67141, "sampling_seconds": 10 }
```

### `GET /api/v1/metrics/summary?start&end&drop_threshold=0.5&min_duration_s=60`
Los parámetros `drop_threshold` y `min_duration_s` son opcionales (mismos defaults que `/incidents`) y afectan `availability_pct`, `incidents_count` y `total_downtime_s`.
```json
{
  "start": "...", "end": "...",
  "last_value": 5630566, "avg": 3500000.5, "min": 0, "max": 6198472,
  "min_at": "...", "max_at": "...",
  "availability_pct": 98.7,
  "incidents_count": 12, "total_downtime_s": 5400,
  "gaps_count": 17, "total_gap_s": 190000,
  "change_pct_vs_previous_period": -3.2,
  "samples": 67141
}
```

### `GET /api/v1/metrics/timeseries?start&end&interval=5min&agg=mean`
`interval` ∈ `1min|5min|15min|1h|1d` (default: se elige automáticamente para devolver ≤ 2000 puntos si se omite).
`agg` ∈ `mean|min|max`.
```json
{ "interval": "5min", "agg": "mean",
  "points": [ { "timestamp": "...", "value": 3287856.0 } ] }
```
Los huecos se devuelven como `value: null` para que el gráfico los muestre cortados.

### `GET /api/v1/metrics/daily?start&end&drop_threshold=0.5&min_duration_s=60`
Parámetros de incidente opcionales igual que en `/metrics/summary`.
Tabla por día.
```json
[ { "date": "2026-02-01", "avg": 0, "min": 0, "max": 0, "availability_pct": 0,
    "incidents_count": 0, "downtime_s": 0, "coverage_pct": 0 } ]
```

### `GET /api/v1/metrics/hourly-pattern?start&end`
Heatmap día × hora (promedio).
```json
[ { "date": "2026-02-01", "hour": 7, "avg": 1234.5 } ]
```

### `GET /api/v1/incidents?start&end&drop_threshold=0.5&min_duration_s=60&limit=100`
```json
[ { "start": "...", "end": "...", "duration_s": 120, "min_value": 40401,
    "baseline": 2100000, "drop_pct": 98.1 } ]
```

### `GET /api/v1/gaps?start&end`
```json
[ { "start": "...", "end": "...", "duration_s": 21900 } ]
```

### `POST /api/v1/chat`
Request:
```json
{ "messages": [ { "role": "user", "content": "¿Cuál fue la peor caída del 7 de febrero?" } ],
  "context": { "start": "...", "end": "..." } }
```
- `messages`: historial completo (el backend es stateless).
- `context` opcional: filtros activos del dashboard, para que "en este periodo" tenga sentido.

Response:
```json
{ "answer": "texto en markdown",
  "tools_used": ["get_incidents"],
  "chart": null }
```
`chart` (opcional) permite al chatbot devolver datos para que el frontend dibuje un mini-gráfico:
`{ "type": "line" | "bar", "title": "...", "points": [ { "x": "...", "y": 0 } ] }`.
Sólo viene relleno cuando el modelo usó `get_timeseries` (→ `line`) o `get_daily_stats` (→ `bar`); en otro caso es `null`.

Herramientas que el LLM puede usar (wrappers de `analytics.py`): `get_data_range`, `get_summary`, `get_timeseries`, `get_daily_stats`, `get_incidents`, `get_gaps`, `compare_periods`.
Si falta la key del proveedor activo (`GROK_API_KEY` o `ANTHROPIC_API_KEY`, según `LLM_PROVIDER`), `/chat` responde 503 con un mensaje claro y el resto de la API sigue funcionando.
Si falla el proveedor del LLM, responde **502**. El frontend debe mostrar ambos casos como mensaje de error en el chat.

## 5. Configuración (variables de entorno)

Backend (`backend/.env.example`):
```
LLM_PROVIDER=grok                  # grok | anthropic
LLM_MODEL=                         # vacío = default del proveedor (grok: grok-4.7, anthropic: claude-opus-5-6)
LLM_EFFORT=medium                  # grok: low|medium|high|xhigh · anthropic: low|medium|high
LLM_MAX_TOOL_ITERATIONS=8

# Grok (xAI)
GROK_API_KEY=
GROK_BASE_URL=https://api.grok.com/v1

# Claude (Anthropic), sólo si LLM_PROVIDER=anthropic
ANTHROPIC_API_KEY=
LLM_FALLBACKS=true                 # fallback del servidor si el modelo rechaza la petición
CORS_ORIGINS=http://localhost:5173,https://<tu-app>.vercel.app
CORS_ORIGIN_REGEX=                 # opcional, p. ej. para previews de Vercel
DATA_PATH=data/availability.parquet
```
Frontend (`frontend/.env.example`):
```
VITE_API_BASE_URL=http://localhost:8000
```

## 6. Reglas de trabajo entre sesiones

- **Backend** sólo modifica `backend/`. **Frontend** sólo modifica `frontend/`.
- Nadie cambia el contrato de la sección 4 por su cuenta; si hace falta, se propone y se actualiza este archivo.
- El frontend puede avanzar con **mocks** basados en los ejemplos JSON de arriba mientras el backend no esté listo.
- Puertos locales: backend `8000`, frontend `5173`.
- Commits pequeños con prefijo `backend:` / `frontend:` / `docs:`.
