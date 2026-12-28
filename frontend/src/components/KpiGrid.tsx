import type { ReactNode } from 'react'
import type { Summary } from '../types/api'
import { formatCompact, formatDateTime, formatDuration, formatNumber, formatPct, formatSignedPct } from '../lib/format'

interface Kpi {
  label: string
  value: string
  hint?: ReactNode
  tone?: 'default' | 'good' | 'warn' | 'bad'
  title?: string
}

const TONES: Record<NonNullable<Kpi['tone']>, string> = {
  default: 'text-ink',
  good: 'text-emerald-700',
  warn: 'text-amber-700',
  bad: 'text-red-700',
}

function availabilityTone(pct: number): Kpi['tone'] {
  if (pct >= 99) return 'good'
  if (pct >= 95) return 'warn'
  return 'bad'
}

export function buildKpis(s: Summary): Kpi[] {
  const change = s.change_pct_vs_previous_period
  return [
    {
      label: 'Tiendas visibles (último dato)',
      value: formatCompact(s.last_value),
      title: formatNumber(s.last_value),
      hint: `al ${formatDateTime(s.end, 'dd MMM HH:mm')}`,
    },
    {
      label: 'Promedio del periodo',
      value: formatCompact(s.avg),
      title: formatNumber(s.avg),
      hint:
        change === null ? 'sin periodo anterior' : (
          <span className={change >= 0 ? 'text-emerald-700' : 'text-red-700'}>
            {formatSignedPct(change)} vs. periodo anterior
          </span>
        ),
    },
    {
      label: 'Pico',
      value: formatCompact(s.max),
      title: formatNumber(s.max),
      hint: formatDateTime(s.max_at, 'dd MMM HH:mm'),
    },
    {
      label: 'Mínimo',
      value: formatCompact(s.min),
      title: formatNumber(s.min),
      hint: formatDateTime(s.min_at, 'dd MMM HH:mm'),
    },
    {
      label: 'Disponibilidad',
      value: formatPct(s.availability_pct, 2),
      tone: availabilityTone(s.availability_pct),
      hint: 'tiempo sin incidentes / tiempo con datos',
    },
    {
      label: 'Incidentes',
      value: formatNumber(s.incidents_count),
      tone: s.incidents_count > 0 ? 'bad' : 'good',
      hint: `${formatDuration(s.total_downtime_s)} en caída`,
    },
    {
      label: 'Huecos de datos',
      value: formatNumber(s.gaps_count),
      hint: `${formatDuration(s.total_gap_s)} sin monitoreo · ${formatNumber(s.samples)} muestras`,
    },
  ]
}

export function KpiGrid({ summary }: { summary: Summary }) {
  return (
    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7">
      {buildKpis(summary).map((k) => (
        <div key={k.label} className="rounded-2xl border border-stone-200 bg-white px-4 py-3 shadow-xs">
          <dt className="text-xs font-medium text-stone-500">{k.label}</dt>
          <dd className={`num mt-1 text-2xl font-semibold ${TONES[k.tone ?? 'default']}`} title={k.title}>
            {k.value}
          </dd>
          {k.hint && <dd className="mt-0.5 text-xs text-stone-500">{k.hint}</dd>}
        </div>
      ))}
    </dl>
  )
}
