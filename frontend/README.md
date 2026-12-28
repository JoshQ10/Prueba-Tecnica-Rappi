# Frontend — Dashboard de disponibilidad de tiendas

SPA en React que muestra el histórico de tiendas visibles (`synthetic_monitoring_visible_stores`) y trae un
asistente conversacional que responde con los mismos datos. Consume la API descrita en
[`docs/ARQUITECTURA.md`](../docs/ARQUITECTURA.md) (sección 4).

## Stack

| Herramienta | Uso / por qué |
|---|---|
| React 18 + Vite + TypeScript | SPA estática que Vercel despliega sin configuración. Los tipos de `src/types/api.ts` reflejan el contrato. |
| Apache ECharts (`echarts-for-react`, importación modular) | Zoom sobre series largas (`dataZoom`), heatmap día × hora y áreas para marcar incidentes. |
| TanStack Query | Caché por filtros, estados de carga/error y `keepPreviousData` para que los gráficos no parpadeen al filtrar. |
| Tailwind CSS v4 | Estilos con la paleta Rappi (`--color-rappi-500: #FF441F`). |
| date-fns / date-fns-tz | Fechas en hora Colombia (`America/Bogota`) sin importar la zona del navegador. |
| react-markdown | Respuestas del chat en markdown. |
| Vitest + Testing Library | Pruebas unitarias y de componentes. |

## Funcionalidades

- **Filtros**: presets *Todo / Último día / Últimas 24 h / Por día*, rango manual (desde/hasta), intervalo de
  agregación (`auto`, 1 min… 1 día) con función (promedio/mín/máx), umbral de caída y duración mínima de incidente.
  El umbral y la duración se envían a `/metrics/summary`, `/metrics/daily` e `/incidents`, así que los KPIs, la
  tabla diaria y la tabla de incidentes usan siempre la misma definición de incidente.
- **KPIs** (`/metrics/summary`): último valor, promedio con variación contra el periodo anterior, pico, mínimo,
  disponibilidad, incidentes con tiempo caído, huecos de datos y número de muestras.
- **Serie temporal** (`/metrics/timeseries`): zoom con la rueda o el deslizador; los huecos (`null`) se ven como
  cortes y los incidentes (`/incidents`) como áreas rojas.
- **Heatmap día × hora** (`/metrics/hourly-pattern`).
- **Tabla diaria** ordenable (`/metrics/daily`).
- **Incidentes y huecos** (`/incidents`, `/gaps`) en pestañas. Al hacer clic en un incidente, el dashboard se
  acerca a ±1 h a su alrededor.
- **Asistente** (`POST /chat`): panel lateral que envía todo el historial y los filtros activos en `context`.
  Renderiza markdown, el mini-gráfico opcional (`chart`) y las herramientas que consultó. Los errores 503 (sin
  API key) y 502 (falló el proveedor del LLM) aparecen como mensajes dentro del chat. El panel se carga de forma
  diferida la primera vez que se abre.

## Desarrollo local

Requisitos: Node 20 o superior.

```bash
cd frontend
npm install
cp .env.example .env.local     # ajusta VITE_API_BASE_URL si hace falta
npm run dev                    # http://localhost:5173
```

Con el backend corriendo en `http://localhost:8000` (ver el README del backend), el dashboard usa datos reales.
El backend debe tener `http://localhost:5173` en `CORS_ORIGINS`.

**Sin backend**: pon `VITE_USE_MOCKS=true` en `.env.local`. Así se usa una API simulada en el navegador
(`src/api/mocks.ts`) con la misma forma que los datos reales: rango del 1 al 11 de feb 2026, hueco nocturno
00:06–06:11, 9 caídas nocturnas a las ~00:03 y una caída diurna el 10 feb a las 15:29. Arriba aparece la
etiqueta "Datos de demostración".

### Variables de entorno

| Variable | Default | Descripción |
|---|---|---|
| `VITE_API_BASE_URL` | `http://localhost:8000` | URL del backend, sin barra final. |
| `VITE_USE_MOCKS` | `false` | `true` para usar la API simulada. |

Las variables `VITE_*` se incrustan en el build: si las cambias en Vercel, hay que redesplegar.

## Scripts

| Comando | Qué hace |
|---|---|
| `npm run dev` | Servidor de desarrollo con HMR. |
| `npm run build` | Chequeo de tipos (`tsc`) y build de producción en `dist/`. |
| `npm run preview` | Sirve `dist/` localmente. |
| `npm test` | Pruebas (Vitest). |
| `npm run coverage` | Pruebas con reporte de cobertura en `coverage/`. |

## Pruebas

83 pruebas en 10 archivos, con ~90 % de cobertura de líneas:

- `lib/*.test.ts`: formateo de números, porcentajes y duraciones; zona horaria de Colombia; presets de fecha.
- `api/client.test.ts`: URLs y query strings del contrato, POST del chat y manejo de errores (`detail` string,
  lista de errores 422, cuerpo no JSON, error de red).
- `api/mocks.test.ts`: los mocks devuelven la forma del contrato.
- `components/charts/charts.test.ts`: opciones de ECharts (nulls sin conectar, áreas de incidentes, heatmap).
- `components/*.test.tsx`: KPIs, ordenamiento de tablas, filtros y chat (historial, contexto, 502/503).
- `App.test.tsx`: prueba de humo de la app completa contra la API simulada.

ECharts se reemplaza en las pruebas de componentes porque jsdom no tiene canvas.

## Estructura

```
src/
├── api/          client.ts (fetch + ApiError), mocks.ts, index.ts (elige real o mock)
├── components/   FilterBar, KpiGrid, tables, ChatPanel, ui (Card, estados), charts/
├── hooks/        useDashboardData.ts (consultas de TanStack Query)
├── lib/          format.ts, time.ts
├── state/        filters.tsx (contexto de filtros + rango efectivo)
├── types/        api.ts (contrato)
└── App.tsx
```

## Despliegue en Vercel

1. Importa el repo en Vercel y elige **Root Directory: `frontend`** (preset Vite: build `npm run build`, salida `dist`).
2. Define la variable `VITE_API_BASE_URL=https://<APP>.azurewebsites.net`.
3. Agrega el dominio de Vercel a `CORS_ORIGINS` del backend en Azure.

`vercel.json` reescribe todas las rutas a `index.html` para que recargar la página no dé 404.
La guía completa está en [`docs/DESPLIEGUE.md`](../docs/DESPLIEGUE.md).
