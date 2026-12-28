# Backend: API de disponibilidad de tiendas

API en FastAPI que sirve el dashboard y el chatbot. El contrato completo está en
[`docs/ARQUITECTURA.md`](../docs/ARQUITECTURA.md) y los pasos de despliegue en
[`docs/DESPLIEGUE.md`](../docs/DESPLIEGUE.md).

## Arranque local

Requisitos: Python 3.12.

```powershell
cd backend
py -3.12 -m venv .venv
.venv\Scripts\activate
pip install -r requirements-dev.txt
copy .env.example .env        # y completa GROK_API_KEY (o ANTHROPIC_API_KEY) para usar el chat
uvicorn app.main:app --reload --port 8000
```

- Swagger: http://localhost:8000/docs
- ReDoc: http://localhost:8000/redoc
- Health: http://localhost:8000/api/v1/health

El dataset procesado (`data/availability.parquet`) ya está en el repo. Para regenerarlo desde los CSV
de `../Archivo/`:

```powershell
python scripts/build_dataset.py            # o --src <carpeta> --out <archivo>
```

Debe imprimir `67141 filas | 2026-02-01 06:11:20-05:00 -> 2026-02-11 15:00:00-05:00`.

## Pruebas y lint

```powershell
pytest --cov --cov-report=term-missing
ruff check .
ruff format --check .
```

Hay 106 pruebas con una cobertura del 98 %. Para no depender de red ni de una API key, usan
DataFrames sintéticos pequeños y clientes simulados de OpenAI (Grok) y de Anthropic.

## Estructura

```
app/
├── main.py              # FastAPI, CORS, routers, carga del dataset en el lifespan
├── config.py            # Settings desde variables de entorno / .env
├── repository.py        # DataFrame en memoria + caché de incidentes y gaps
├── api/
│   ├── deps.py          # repositorio cargado y parseo/validación de start/end
│   └── v1/              # health, availability (data/metrics/incidents/gaps), chat
├── schemas/             # modelos Pydantic de respuesta (alimentan Swagger)
└── services/
    ├── etl.py           # CSV ancho -> serie normalizada -> parquet
    ├── analytics.py     # funciones puras: summary, timeseries, daily, incidentes...
    ├── chat.py          # prompt, herramientas y su ejecución (comunes a los proveedores)
    └── llm_providers.py # adaptadores Grok (Responses API) y Claude (Messages API)
scripts/build_dataset.py
tests/
startup.sh               # comando de arranque en Azure
```

## Endpoints (`/api/v1`)

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/health` | Estado y si el dataset está cargado |
| GET | `/data/range` | Primera/última muestra, filas, muestreo |
| GET | `/metrics/summary` | KPIs del periodo (`drop_threshold`, `min_duration_s`) |
| GET | `/metrics/timeseries` | Serie re-muestreada (`interval`, `agg`); huecos con `null` |
| GET | `/metrics/daily` | Tabla por día (`drop_threshold`, `min_duration_s`) |
| GET | `/metrics/hourly-pattern` | Heatmap día × hora |
| GET | `/incidents` | Caídas (`drop_threshold`, `min_duration_s`, `limit`) |
| GET | `/gaps` | Huecos de monitoreo |
| POST | `/chat` | Chatbot (historial + contexto de filtros) |

Todos los GET aceptan `start` y `end` en ISO 8601. Si una fecha llega sin zona horaria, se toma como
America/Bogota. Un rango invertido devuelve 400.

## Decisiones

- **Sin base de datos.** Son 67 mil filas: pandas las tiene en memoria y responde en milisegundos.
  Los incidentes y gaps se calculan una vez sobre el dataset completo, se guardan en caché y luego
  se recortan al rango pedido. Así la mediana móvil de referencia no cambia según el filtro que se
  aplique.
- **Incidentes.** Se marca una muestra como caída cuando vale menos de `(1 - drop_threshold)` × la
  mediana de los 30 minutos anteriores, sin contar la muestra actual. Las muestras marcadas y
  seguidas (con no más de 60 s entre ellas) forman un incidente. El incidente termina en la última
  muestra marcada más 10 s.
- **Hallazgo en los datos.** Casi todas las noches, cerca de las 00:03, el número de tiendas cae en
  más del 98 %. Justo después empieza el hueco de monitoreo, que va de las 00:06 a las 06:11. Esas
  caídas cuentan como incidentes porque cumplen la definición, y parecen un cierre nocturno
  recurrente. El único incidente diurno es el del 10 feb, de 15:29 a 15:42, con una caída del 71 %.
  El prompt del chatbot conoce este patrón.
- **Chatbot.**
  - Las 8 herramientas llaman a las mismas funciones de `analytics.py` que usan los endpoints, así
    que el modelo no puede inventar cifras. El prompt, las definiciones de herramientas y su
    ejecución son comunes; cada proveedor sólo adapta el formato del bucle de tool use.
  - **Grok (por defecto, `LLM_PROVIDER=grok`).** Usa el SDK `openai` contra el Responses API de
    xAI (`client.responses.create`), con base URL `https://api.grok.com/v1`; `https://api.x.ai/v1` es
    la misma API y se puede poner en `GROK_BASE_URL`. Modelo `grok-4.7` y `reasoning.effort` desde
    `LLM_EFFORT` (`max` se envía como `xhigh`, que es el máximo de Grok). Las herramientas van en el
    formato plano `{"type": "function", "name", "description", "parameters"}`. Los resultados se
    devuelven como `function_call_output`. El historial se reenvía completo en cada vuelta, con los
    items de razonamiento sin modificar, como pide la documentación de xAI.
  - **Claude (`LLM_PROVIDER=anthropic`).** Bucle manual sobre `client.beta.messages.create`, modelo
    `claude-opus-5-6` con `effort` medium y *fallback* del servidor (`fallbacks: "default"`): si el
    modelo rechaza una petición, otro modelo la responde. Se apaga con `LLM_FALLBACKS=false`. Opus
    5.6 exige retención de datos de 30 días; con zero data retention usa
    `LLM_MODEL=claude-opus-5-5`.
  - Si falta la key del proveedor activo, `/chat` responde 503 y nombra la variable. Si el proveedor
    falla (credencial inválida, sin créditos, límite de uso, red), responde 502 con el motivo.
  - `chart` se llena automáticamente cuando el modelo llamó a `get_timeseries` (línea) o a
    `get_daily_stats` (barras).

## Variables de entorno

| Variable | Default | Uso |
|---|---|---|
| `LLM_PROVIDER` | `grok` | Proveedor del chat: `grok` o `anthropic` |
| `GROK_API_KEY` | — | Credencial de xAI. Con `grok`, sin ella `/chat` devuelve 503 |
| `GROK_BASE_URL` | `https://api.grok.com/v1` | Endpoint de xAI (alternativa: `https://api.x.ai/v1`) |
| `ANTHROPIC_API_KEY` | — | Credencial de Claude. Con `anthropic`, sin ella `/chat` devuelve 503 |
| `LLM_MODEL` | vacío | Vacío = `grok-4.7` (Grok) o `claude-opus-5-6` (Claude) |
| `LLM_EFFORT` | `medium` | `low` / `medium` / `high` / `xhigh` / `max` |
| `LLM_FALLBACKS` | `true` | Sólo Claude: fallback del servidor ante rechazos |
| `LLM_MAX_TOOL_ITERATIONS` | `8` | Tope de vueltas del bucle de herramientas |
| `CORS_ORIGINS` | `http://localhost:5173` | Orígenes separados por comas |
| `CORS_ORIGIN_REGEX` | — | Regex para orígenes extra (previews de Vercel) |
| `DATA_PATH` | `data/availability.parquet` | Ruta relativa a `backend/` o absoluta |

## Despliegue (Azure App Service)

La carpeta que se despliega es `backend/`, que trae el parquet, `requirements.txt` y `startup.sh`.
El comando de arranque es:

```
gunicorn -w 2 -k uvicorn.workers.UvicornWorker -b 0.0.0.0:${PORT:-8000} --timeout 120 app.main:app
```

El `--timeout 120` da margen al chat, que puede encadenar varias llamadas al modelo. Los pasos
completos están en [`docs/DESPLIEGUE.md`](../docs/DESPLIEGUE.md).
