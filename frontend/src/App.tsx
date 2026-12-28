import { Suspense, lazy, useState } from 'react'
import { USE_MOCKS } from './api'
import { Card, ErrorState, Spinner, QueryView } from './components/ui'
import { FilterBar } from './components/FilterBar'
import { KpiGrid } from './components/KpiGrid'
import { TimeSeriesChart } from './components/charts/TimeSeriesChart'
import { HourlyHeatmap } from './components/charts/HourlyHeatmap'
import { DailyTable, GapsTable, IncidentsTable } from './components/tables'
import { FiltersProvider, useFilters } from './state/filters'
import {
  useDaily,
  useDataRange,
  useGaps,
  useHourlyPattern,
  useIncidents,
  useSummary,
  useTimeseries,
} from './hooks/useDashboardData'
import type { DataRange, Incident } from './types/api'
import { HOUR_MS, toBogotaIso } from './lib/time'
import { formatDateTime, formatNumber, formatPct } from './lib/format'

// El chat (y react-markdown) se descarga sólo la primera vez que se abre.
const ChatPanel = lazy(() => import('./components/ChatPanel').then((m) => ({ default: m.ChatPanel })))

function Header({ onOpenChat }: { onOpenChat: () => void }) {
  return (
    <header className="border-b border-stone-200 bg-white">
      <div className="mx-auto flex max-w-[1400px] items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-3">
          <span className="grid size-9 place-items-center rounded-xl bg-rappi-500 text-white" aria-hidden>
            <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2.5">
              <path d="M4 16l5-6 4 3 7-8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
          <div>
            <h1 className="text-lg leading-tight font-semibold">Disponibilidad de tiendas</h1>
            <p className="text-xs text-stone-500">Histórico de tiendas visibles · hora Colombia (UTC−5)</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {USE_MOCKS && (
            <span className="hidden rounded-full bg-amber-100 px-2.5 py-1 text-xs font-medium text-amber-800 sm:inline">
              Datos de demostración
            </span>
          )}
          <button
            type="button"
            onClick={onOpenChat}
            className="rounded-lg bg-rappi-500 px-3 py-2 text-sm font-medium text-white shadow-xs hover:bg-rappi-600"
          >
            Preguntar al asistente
          </button>
        </div>
      </div>
    </header>
  )
}

function Dashboard({ dataRange }: { dataRange: DataRange }) {
  const { setFilters } = useFilters()
  const summary = useSummary()
  const timeseries = useTimeseries()
  const incidents = useIncidents()
  const daily = useDaily()
  const hourly = useHourlyPattern()
  const gaps = useGaps()
  const [tab, setTab] = useState<'incidents' | 'gaps'>('incidents')

  // Al hacer clic en un incidente se acerca la vista a ±1 h alrededor de él.
  const focusIncident = (i: Incident) => {
    const start = Math.max(new Date(i.start).getTime() - HOUR_MS, new Date(dataRange.start).getTime())
    const end = Math.min(new Date(i.end).getTime() + HOUR_MS, new Date(dataRange.end).getTime())
    setFilters({ preset: 'custom', start: toBogotaIso(start), end: toBogotaIso(end), interval: 'auto' })
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  return (
    <div className="space-y-4">
      <Card>
        <FilterBar dataRange={dataRange} />
      </Card>

      <QueryView query={summary}>{(s) => <KpiGrid summary={s} />}</QueryView>

      <Card
        title="Tiendas visibles en el tiempo"
        subtitle={
          timeseries.data
            ? `Intervalo ${timeseries.data.interval} · ${formatNumber(timeseries.data.points.length)} puntos · áreas rojas = incidentes · cortes = sin datos`
            : 'Arrastra o usa la rueda del mouse para hacer zoom'
        }
      >
        <QueryView query={timeseries} isEmpty={(d) => d.points.length === 0}>
          {(ts) => <TimeSeriesChart series={ts} incidents={incidents.data} />}
        </QueryView>
      </Card>

      <div className="grid gap-4 xl:grid-cols-5">
        <Card className="xl:col-span-2" title="Patrón por hora" subtitle="Promedio de tiendas visibles por día y hora">
          <QueryView query={hourly} isEmpty={(d) => d.length === 0}>
            {(cells) => <HourlyHeatmap cells={cells} />}
          </QueryView>
        </Card>
        <Card className="xl:col-span-3" title="Resumen diario" subtitle="Clic en un encabezado para ordenar">
          <QueryView query={daily} isEmpty={(d) => d.length === 0}>
            {(rows) => <DailyTable rows={rows} />}
          </QueryView>
        </Card>
      </div>

      <Card
        title={tab === 'incidents' ? 'Incidentes' : 'Huecos de datos'}
        subtitle={
          tab === 'incidents'
            ? 'Caídas frente a la mediana móvil de 30 min. Clic en una fila para verla en la gráfica.'
            : 'Periodos sin monitoreo (no cuentan como incidente).'
        }
        actions={
          <div role="tablist" className="flex rounded-lg border border-stone-300 p-0.5 text-sm">
            {(
              [
                ['incidents', `Incidentes${incidents.data ? ` (${incidents.data.length})` : ''}`],
                ['gaps', `Huecos${gaps.data ? ` (${gaps.data.length})` : ''}`],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                role="tab"
                type="button"
                aria-selected={tab === id}
                onClick={() => setTab(id)}
                className={`rounded-md px-2.5 py-1 ${tab === id ? 'bg-stone-800 text-white' : 'text-stone-600 hover:bg-stone-100'}`}
              >
                {label}
              </button>
            ))}
          </div>
        }
      >
        {tab === 'incidents' ? (
          <QueryView query={incidents} isEmpty={(d) => d.length === 0} empty="No hay incidentes con el umbral seleccionado. 🎉">
            {(rows) => <IncidentsTable rows={rows} onSelect={focusIncident} />}
          </QueryView>
        ) : (
          <QueryView query={gaps} isEmpty={(d) => d.length === 0} empty="No hay huecos de datos en el periodo.">
            {(rows) => <GapsTable rows={rows} />}
          </QueryView>
        )}
      </Card>

      <footer className="pb-6 text-center text-xs text-stone-400">
        Datos del {formatDateTime(dataRange.start, 'dd MMM yyyy HH:mm')} al{' '}
        {formatDateTime(dataRange.end, 'dd MMM yyyy HH:mm')} · {formatNumber(dataRange.rows)} muestras cada{' '}
        {dataRange.sampling_seconds} s
        {summary.data && <> · disponibilidad global del filtro {formatPct(summary.data.availability_pct, 2)}</>}
      </footer>
    </div>
  )
}

export default function App() {
  const [chatOpen, setChatOpen] = useState(false)
  const [chatMounted, setChatMounted] = useState(false)
  const openChat = () => {
    setChatMounted(true)
    setChatOpen(true)
  }
  const dataRange = useDataRange()

  return (
    <FiltersProvider dataRange={dataRange.data}>
      <div className="min-h-screen">
        <Header onOpenChat={openChat} />
        <main className="mx-auto max-w-[1400px] px-4 py-4 sm:px-6">
          {dataRange.isError ? (
            <Card>
              <ErrorState error={dataRange.error} onRetry={() => dataRange.refetch()} />
            </Card>
          ) : dataRange.data ? (
            <Dashboard dataRange={dataRange.data} />
          ) : (
            <Spinner label="Cargando rango de datos…" />
          )}
        </main>
        {chatMounted && (
          <Suspense fallback={null}>
            <ChatPanel open={chatOpen} onClose={() => setChatOpen(false)} />
          </Suspense>
        )}
        {chatOpen && (
          <div className="fixed inset-0 z-30 bg-black/20 sm:hidden" aria-hidden onClick={() => setChatOpen(false)} />
        )}
      </div>
    </FiltersProvider>
  )
}
