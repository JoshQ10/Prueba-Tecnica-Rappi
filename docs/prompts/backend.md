Eres la sesión de **backend** del proyecto. Lee primero `CLAUDE.md`, `docs/ARQUITECTURA.md` y `docs/DESPLIEGUE.md`.
Trabaja sólo dentro de `backend/`.

Objetivo: implementar la API FastAPI exactamente según la sección 4 del contrato.

Orden sugerido:
1. Estructura de `backend/`, `requirements.txt` (fastapi, uvicorn, gunicorn, pandas, pyarrow, pydantic-settings, anthropic) y `requirements-dev.txt` (pytest, pytest-cov, httpx, ruff).
2. `scripts/build_dataset.py` + `services/etl.py`: leer `../Archivo/*.csv` (formato ancho), parsear timestamps (primeros 24 caracteres, zona America/Bogota), deduplicar, ordenar y guardar `data/availability.parquet`. Verifica que salgan 67.141 filas.
3. `services/analytics.py` con funciones puras (summary, timeseries con resample, daily, hourly-pattern, incidents, gaps, compare_periods) usando las definiciones de negocio del contrato.
4. Routers en `api/v1/` con modelos Pydantic de respuesta, descripciones y ejemplos para que Swagger quede completo (tags, `summary`, `description`, `examples`).
5. `services/chat.py`: Claude con tool use; las tools llaman a `analytics.py`. Antes de escribirlo invoca el skill `claude-api` para usar el SDK y el modelo correctos. Sin API key → 503.
6. Tests con pytest: ETL (parseo, dedupe), analytics (incidentes y gaps con DataFrames sintéticos pequeños), endpoints con TestClient, y chat con el cliente de Anthropic mockeado. Objetivo ≥ 80 % de cobertura.
7. CORS desde `CORS_ORIGINS` / `CORS_ORIGIN_REGEX`, `.env.example`, `startup.sh`, y una sección de backend para el README.

Si necesitas cambiar el contrato, no lo hagas: descríbeme el cambio para que el orquestador lo apruebe.
