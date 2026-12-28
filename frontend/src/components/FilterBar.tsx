import { useId } from 'react'
import { AGGS, INTERVALS, type Agg, type DataRange, type Interval } from '../types/api'
import { PRESETS, daysBetween, fromInputValue, toInputValue } from '../lib/time'
import { formatDay } from '../lib/format'
import { useFilters } from '../state/filters'

const INTERVAL_LABELS: Record<Interval | 'auto', string> = {
  auto: 'Automático',
  '1min': '1 minuto',
  '5min': '5 minutos',
  '15min': '15 minutos',
  '1h': '1 hora',
  '1d': '1 día',
}

const AGG_LABELS: Record<Agg, string> = { mean: 'Promedio', min: 'Mínimo', max: 'Máximo' }
const THRESHOLDS = [0.3, 0.5, 0.7, 0.9]
const MIN_DURATIONS = [
  { value: 30, label: '30 s' },
  { value: 60, label: '1 min' },
  { value: 300, label: '5 min' },
]

export function FilterBar({ dataRange }: { dataRange: DataRange }) {
  const { filters, setFilters, reset, range } = useFilters()
  const id = useId()
  const days = daysBetween(dataRange.start, dataRange.end)
  const min = toInputValue(dataRange.start)
  const max = toInputValue(dataRange.end)

  const onDateChange = (key: 'start' | 'end', value: string) => {
    const iso = fromInputValue(value)
    if (!iso) return
    setFilters({ preset: 'custom', start: range.start, end: range.end, [key]: iso })
  }

  return (
    <div className="flex flex-wrap items-end gap-x-4 gap-y-3" aria-label="Filtros">
      <fieldset>
        <legend className="label">Periodo</legend>
        <div className="flex flex-wrap rounded-lg border border-stone-300 bg-white p-0.5 shadow-xs">
          {PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              aria-pressed={filters.preset === p.id}
              onClick={() => setFilters({ preset: p.id, day: p.id === 'day' ? (filters.day ?? days.at(-1)) : filters.day })}
              className={`rounded-md px-2.5 py-1 text-sm transition-colors ${
                filters.preset === p.id ? 'bg-rappi-500 text-white' : 'text-stone-600 hover:bg-stone-100'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </fieldset>

      {filters.preset === 'day' && (
        <div>
          <label className="label" htmlFor={`${id}-day`}>
            Día
          </label>
          <select
            id={`${id}-day`}
            className="field"
            value={filters.day ?? days.at(-1)}
            onChange={(e) => setFilters({ day: e.target.value })}
          >
            {days.map((d) => (
              <option key={d} value={d}>
                {formatDay(d)}
              </option>
            ))}
          </select>
        </div>
      )}

      <div>
        <label className="label" htmlFor={`${id}-start`}>
          Desde
        </label>
        <input
          id={`${id}-start`}
          type="datetime-local"
          className="field"
          min={min}
          max={max}
          value={range.start ? toInputValue(range.start) : ''}
          onChange={(e) => onDateChange('start', e.target.value)}
        />
      </div>
      <div>
        <label className="label" htmlFor={`${id}-end`}>
          Hasta
        </label>
        <input
          id={`${id}-end`}
          type="datetime-local"
          className="field"
          min={min}
          max={max}
          value={range.end ? toInputValue(range.end) : ''}
          onChange={(e) => onDateChange('end', e.target.value)}
        />
      </div>

      <div>
        <label className="label" htmlFor={`${id}-interval`}>
          Agregación
        </label>
        <div className="flex gap-1.5">
          <select
            id={`${id}-interval`}
            className="field"
            value={filters.interval}
            onChange={(e) => setFilters({ interval: e.target.value as Interval | 'auto' })}
          >
            {(['auto', ...INTERVALS] as const).map((i) => (
              <option key={i} value={i}>
                {INTERVAL_LABELS[i]}
              </option>
            ))}
          </select>
          <select
            aria-label="Función de agregación"
            className="field"
            value={filters.agg}
            onChange={(e) => setFilters({ agg: e.target.value as Agg })}
          >
            {AGGS.map((a) => (
              <option key={a} value={a}>
                {AGG_LABELS[a]}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div>
        <label className="label" htmlFor={`${id}-threshold`}>
          Umbral de caída
        </label>
        <div className="flex gap-1.5">
          <select
            id={`${id}-threshold`}
            className="field"
            value={filters.dropThreshold}
            onChange={(e) => setFilters({ dropThreshold: Number(e.target.value) })}
          >
            {THRESHOLDS.map((t) => (
              <option key={t} value={t}>
                ≥ {Math.round(t * 100)} %
              </option>
            ))}
          </select>
          <select
            aria-label="Duración mínima del incidente"
            className="field"
            value={filters.minDurationS}
            onChange={(e) => setFilters({ minDurationS: Number(e.target.value) })}
          >
            {MIN_DURATIONS.map((d) => (
              <option key={d.value} value={d.value}>
                ≥ {d.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <button
        type="button"
        onClick={reset}
        className="rounded-lg px-2.5 py-1.5 text-sm text-stone-500 hover:bg-stone-100 hover:text-stone-800"
      >
        Restablecer
      </button>
    </div>
  )
}
