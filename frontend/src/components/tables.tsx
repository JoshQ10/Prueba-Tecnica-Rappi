import { useMemo, useState, type ReactNode } from 'react'
import type { DailyStat, Gap, Incident } from '../types/api'
import { formatDateTime, formatDay, formatDuration, formatNumber, formatPct } from '../lib/format'

export interface Column<T> {
  key: string
  header: string
  render: (row: T) => ReactNode
  sortValue?: (row: T) => number | string
  align?: 'left' | 'right'
}

type SortState = { key: string; dir: 'asc' | 'desc' } | null

export function SortableTable<T>({
  rows,
  columns,
  rowKey,
  initialSort = null,
  onRowClick,
  rowTitle,
  caption,
}: {
  rows: T[]
  columns: Column<T>[]
  rowKey: (row: T) => string
  initialSort?: SortState
  onRowClick?: (row: T) => void
  rowTitle?: string
  caption: string
}) {
  const [sort, setSort] = useState<SortState>(initialSort)

  const sorted = useMemo(() => {
    const col = sort && columns.find((c) => c.key === sort.key)
    if (!col?.sortValue || !sort) return rows
    const get = col.sortValue
    return [...rows].sort((a, b) => {
      const va = get(a)
      const vb = get(b)
      const cmp = va < vb ? -1 : va > vb ? 1 : 0
      return sort.dir === 'asc' ? cmp : -cmp
    })
  }, [rows, columns, sort])

  const toggle = (key: string) =>
    setSort((s) => (s?.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'desc' }))

  return (
    <div className="-mx-4 overflow-x-auto sm:mx-0">
      <table className="w-full min-w-[560px] text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-stone-200 text-xs text-stone-500">
            {columns.map((c) => {
              const active = sort?.key === c.key
              const ariaSort = active ? (sort!.dir === 'asc' ? 'ascending' : 'descending') : 'none'
              return (
                <th
                  key={c.key}
                  scope="col"
                  aria-sort={c.sortValue ? ariaSort : undefined}
                  className={`px-3 py-2 font-medium whitespace-nowrap ${c.align === 'right' ? 'text-right' : 'text-left'}`}
                >
                  {c.sortValue ? (
                    <button
                      type="button"
                      onClick={() => toggle(c.key)}
                      className={`inline-flex items-center gap-1 hover:text-stone-800 ${active ? 'text-stone-800' : ''}`}
                    >
                      {c.header}
                      <span aria-hidden className="text-[10px]">
                        {active ? (sort!.dir === 'asc' ? '▲' : '▼') : '↕'}
                      </span>
                    </button>
                  ) : (
                    c.header
                  )}
                </th>
              )
            })}
          </tr>
        </thead>
        <tbody>
          {sorted.map((row) => (
            <tr
              key={rowKey(row)}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
              title={rowTitle}
              className={`border-b border-stone-100 last:border-0 ${onRowClick ? 'cursor-pointer hover:bg-rappi-50' : ''}`}
            >
              {columns.map((c) => (
                <td
                  key={c.key}
                  className={`num px-3 py-2 whitespace-nowrap ${c.align === 'right' ? 'text-right' : 'text-left'}`}
                >
                  {c.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function AvailabilityBadge({ pct }: { pct: number }) {
  const tone =
    pct >= 99 ? 'bg-emerald-50 text-emerald-800' : pct >= 95 ? 'bg-amber-50 text-amber-800' : 'bg-red-50 text-red-800'
  return <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${tone}`}>{formatPct(pct, 2)}</span>
}

const dailyColumns: Column<DailyStat>[] = [
  { key: 'date', header: 'Día', render: (r) => formatDay(r.date), sortValue: (r) => r.date },
  { key: 'avg', header: 'Promedio', render: (r) => formatNumber(r.avg), sortValue: (r) => r.avg, align: 'right' },
  { key: 'min', header: 'Mínimo', render: (r) => formatNumber(r.min), sortValue: (r) => r.min, align: 'right' },
  { key: 'max', header: 'Máximo', render: (r) => formatNumber(r.max), sortValue: (r) => r.max, align: 'right' },
  {
    key: 'availability',
    header: 'Disponibilidad',
    render: (r) => <AvailabilityBadge pct={r.availability_pct} />,
    sortValue: (r) => r.availability_pct,
    align: 'right',
  },
  {
    key: 'incidents',
    header: 'Incidentes',
    render: (r) => formatNumber(r.incidents_count),
    sortValue: (r) => r.incidents_count,
    align: 'right',
  },
  {
    key: 'downtime',
    header: 'Tiempo caído',
    render: (r) => formatDuration(r.downtime_s),
    sortValue: (r) => r.downtime_s,
    align: 'right',
  },
  {
    key: 'coverage',
    header: 'Cobertura',
    render: (r) => formatPct(r.coverage_pct),
    sortValue: (r) => r.coverage_pct,
    align: 'right',
  },
]

export function DailyTable({ rows }: { rows: DailyStat[] }) {
  return (
    <SortableTable
      caption="Estadísticas por día"
      rows={rows}
      columns={dailyColumns}
      rowKey={(r) => r.date}
      initialSort={{ key: 'date', dir: 'asc' }}
    />
  )
}

const incidentColumns: Column<Incident>[] = [
  {
    key: 'start',
    header: 'Inicio',
    render: (r) => formatDateTime(r.start, 'EEE dd MMM, HH:mm:ss'),
    sortValue: (r) => r.start,
  },
  {
    key: 'duration',
    header: 'Duración',
    render: (r) => formatDuration(r.duration_s),
    sortValue: (r) => r.duration_s,
    align: 'right',
  },
  {
    key: 'drop',
    header: 'Caída',
    render: (r) => <span className="font-medium text-red-700">−{formatPct(r.drop_pct)}</span>,
    sortValue: (r) => r.drop_pct,
    align: 'right',
  },
  {
    key: 'baseline',
    header: 'Referencia',
    render: (r) => formatNumber(r.baseline),
    sortValue: (r) => r.baseline,
    align: 'right',
  },
  {
    key: 'min',
    header: 'Mínimo',
    render: (r) => formatNumber(r.min_value),
    sortValue: (r) => r.min_value,
    align: 'right',
  },
]

export function IncidentsTable({ rows, onSelect }: { rows: Incident[]; onSelect?: (i: Incident) => void }) {
  return (
    <SortableTable
      caption="Incidentes de caída de tiendas visibles"
      rows={rows}
      columns={incidentColumns}
      rowKey={(r) => r.start}
      initialSort={{ key: 'drop', dir: 'desc' }}
      onRowClick={onSelect}
      rowTitle={onSelect ? 'Clic para ver este incidente en la serie temporal' : undefined}
    />
  )
}

const gapColumns: Column<Gap>[] = [
  { key: 'start', header: 'Desde', render: (r) => formatDateTime(r.start, 'EEE dd MMM, HH:mm:ss'), sortValue: (r) => r.start },
  { key: 'end', header: 'Hasta', render: (r) => formatDateTime(r.end, 'EEE dd MMM, HH:mm:ss'), sortValue: (r) => r.end },
  {
    key: 'duration',
    header: 'Duración',
    render: (r) => formatDuration(r.duration_s),
    sortValue: (r) => r.duration_s,
    align: 'right',
  },
]

export function GapsTable({ rows }: { rows: Gap[] }) {
  return (
    <SortableTable
      caption="Huecos de datos (sin monitoreo)"
      rows={rows}
      columns={gapColumns}
      rowKey={(r) => r.start}
      initialSort={{ key: 'start', dir: 'asc' }}
    />
  )
}
