# Prueba Técnica Rappi — Disponibilidad de tiendas

Dashboard con el histórico de disponibilidad de tiendas y un chatbot que responde preguntas sobre esos mismos datos.

| Parte | Tecnología | Despliegue | Documentación |
|---|---|---|---|
| Backend (API + chatbot) | Python 3.12, FastAPI, pandas, Grok/Claude (tool use) | Azure App Service | [`backend/README.md`](backend/README.md) · Swagger en `/docs` |
| Frontend (dashboard) | React + Vite + TypeScript, ECharts, TanStack Query, Tailwind | Vercel | [`frontend/README.md`](frontend/README.md) |

Documentos de diseño:
- [`docs/ARQUITECTURA.md`](docs/ARQUITECTURA.md): dataset, definiciones de negocio, stack con justificación y contrato de la API.
- [`docs/DESPLIEGUE.md`](docs/DESPLIEGUE.md): paso a paso de Azure + Vercel y cómo conectarlos (CORS).

## Arquitectura

```
 Archivo/*.csv (201 archivos)
        │  scripts/build_dataset.py (ETL)
        ▼
 backend/data/availability.parquet ──► FastAPI ──► /api/v1/metrics, /incidents, /gaps ──┐
                                          │                                             │ HTTPS (JSON)
                                          └─► /api/v1/chat ──► LLM + herramientas ──────┤
                                                              (mismas funciones de      │
                                                               analytics.py)            ▼
                                                                          React SPA en Vercel
                                                                  (KPIs, serie, heatmap, tablas, chat)
```

El chatbot no recibe el dataset en el prompt. Usa *tool use*: el modelo llama a las mismas funciones de `backend/app/services/analytics.py` que alimentan el dashboard, así que sus cifras coinciden con las de los gráficos.

## El dataset

- 201 CSV en formato ancho con una sola métrica, `synthetic_monitoring_visible_stores`: el número de tiendas visibles, muestreado cada 10 s.
- Después de deduplicar quedan **67.141 puntos**, entre el **01-feb-2026 06:11:20** y el **11-feb-2026 15:00:00** (hora Colombia).
- Como no hay un registro online/offline por tienda, la disponibilidad se mide con estas definiciones:
  - **Incidente:** una caída mayor al 50 % frente a la mediana móvil de 30 min, que dura al menos 60 s. Ambos umbrales se ajustan desde el dashboard.
  - **Hueco:** más de 60 s sin datos. Es ausencia de monitoreo y no cuenta como caída.
  - **Disponibilidad:** el porcentaje del tiempo con datos en que no hubo incidente.

**Hallazgos:**
- La disponibilidad global es **99,63 %**, con 10 incidentes.
- 9 de esos incidentes son la caída de cada noche cerca de las 00:03, justo antes del corte de monitoreo de 00:06 a 06:11.
- El único incidente en horario operativo fue el **10-feb de 15:29 a 15:42**: una caída del 71 % durante 13,5 minutos.

## Ejecutar en local

Requisitos: Python 3.12 y Node 20 o superior.

```powershell
# Backend → http://localhost:8000  (Swagger: /docs)
cd backend
py -3.12 -m venv .venv; .venv\Scripts\activate
pip install -r requirements-dev.txt
copy .env.example .env          # añade GROK_API_KEY para el chatbot
uvicorn app.main:app --reload --port 8000

# Frontend → http://localhost:5173
cd frontend
npm install
copy .env.example .env.local    # VITE_API_BASE_URL=http://localhost:8000
npm run dev
```

Sin `GROK_API_KEY` (o `ANTHROPIC_API_KEY` con `LLM_PROVIDER=anthropic`), todo funciona excepto `/chat`, que responde 503. Para trabajar el frontend sin backend, usa `VITE_USE_MOCKS=true`.

Para regenerar el parquet a partir de los CSV: `cd backend; python scripts/build_dataset.py`.

## Pruebas

| Parte | Comando | Estado |
|---|---|---|
| Backend | `cd backend; pytest --cov=app` | 106 tests, ~98 % de cobertura. El LLM se mockea. |
| Frontend | `cd frontend; npm test` | 83 tests (Vitest + Testing Library), ~90 % de cobertura. |
| Lint | `cd backend; ruff check .` · `cd frontend; npm run build` (tsc) | OK |

## Despliegue

1. **Backend → Azure App Service** (Linux, Python 3.12): ver [`docs/DESPLIEGUE.md`](docs/DESPLIEGUE.md#1-backend-en-azure-app-service-linux-python-312). La API key y el resto de variables se configuran como *App Settings*.
2. **Frontend → Vercel**: importar el repositorio con *Root Directory* `frontend` y la variable `VITE_API_BASE_URL` apuntando a la URL de Azure.
3. **Conectar ambos**: añadir el dominio de Vercel a `CORS_ORIGINS` en Azure.

<!-- URLs públicas: completar tras el despliegue -->
- API: https://rappi-availability-api-jq.azurewebsites.net/docs
- Dashboard: https://disponibilidad-tiendas-rappi.vercel.app

## Estructura

```
├── Archivo/        CSV originales (fuente del ETL)
├── backend/        API FastAPI, ETL, chatbot y tests
├── frontend/       SPA React del dashboard y chat
└── docs/           arquitectura, contrato de API, despliegue y prompts de las sesiones
```
