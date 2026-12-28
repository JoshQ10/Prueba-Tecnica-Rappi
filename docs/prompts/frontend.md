Eres la sesión de **frontend** del proyecto. Lee primero `CLAUDE.md`, `docs/ARQUITECTURA.md` y `docs/DESPLIEGUE.md`.
Trabaja sólo dentro de `frontend/`.

Objetivo: SPA con React 18 + Vite + TypeScript, Tailwind, ECharts (`echarts-for-react`), TanStack Query, date-fns-tz y Vitest.

Contenido del dashboard:
1. **Barra de filtros**: rango de fechas (limitado por `/data/range`), presets (Todo, Último día, Últimas 24 h, Por día), intervalo de agregación y umbral de caída para incidentes.
2. **KPIs** (`/metrics/summary`): tiendas visibles actuales, promedio, pico, mínimo, disponibilidad %, nº de incidentes, tiempo caído, cobertura de datos.
3. **Serie temporal** (`/metrics/timeseries`) con `dataZoom`, huecos cortados (`null`) e incidentes marcados como áreas (`/incidents`).
4. **Heatmap día × hora** (`/metrics/hourly-pattern`).
5. **Tabla diaria** ordenable (`/metrics/daily`) y **tabla de incidentes** (`/incidents`), con hueco de datos aparte (`/gaps`).
6. **Chatbot** como panel lateral/flotante (`POST /chat`): historial en el estado del cliente, envía los filtros activos en `context`, renderiza markdown y, si viene `chart`, un mini-gráfico. Preguntas sugeridas al abrirlo.

Requisitos:
- Tipos TS en `src/types` que reflejen el contrato; cliente en `src/api` usando `import.meta.env.VITE_API_BASE_URL`.
- Mientras el backend no esté disponible, usa mocks basados en los ejemplos del contrato (flag `VITE_USE_MOCKS=true`).
- Estados de carga, vacío y error en cada widget. Responsive. Paleta Rappi (naranja `#FF441F`). Formato de números con separador de miles y fechas en hora Colombia.
- Antes de diseñar los gráficos invoca el skill `dataviz`.
- Pruebas con Vitest + Testing Library (formateadores, cliente API con fetch mockeado, KPIs y chat).
- `vercel.json` con rewrite al `index.html`, `.env.example`, y una sección de frontend para el README.

Si necesitas cambiar el contrato, no lo hagas: descríbeme el cambio para que el orquestador lo apruebe.
