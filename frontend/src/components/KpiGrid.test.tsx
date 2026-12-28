import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { KpiGrid, buildKpis } from './KpiGrid'
import type { Summary } from '../types/api'

const summary: Summary = {
  start: '2026-02-01T06:11:20-05:00',
  end: '2026-02-11T15:00:00-05:00',
  last_value: 5630566,
  avg: 3500000.5,
  min: 0,
  max: 6198472,
  min_at: '2026-02-07T07:53:00-05:00',
  max_at: '2026-02-04T13:00:00-05:00',
  availability_pct: 98.7,
  incidents_count: 12,
  total_downtime_s: 5400,
  gaps_count: 17,
  total_gap_s: 190000,
  change_pct_vs_previous_period: -3.2,
  samples: 67141,
}

describe('KpiGrid', () => {
  it('muestra las métricas clave formateadas', () => {
    render(<KpiGrid summary={summary} />)
    expect(screen.getByText('Disponibilidad')).toBeInTheDocument()
    expect(screen.getByText('98,70 %')).toBeInTheDocument()
    expect(screen.getByText('12')).toBeInTheDocument()
    expect(screen.getByText('1 h 30 min en caída')).toBeInTheDocument()
    expect(screen.getByText('2 d 4 h sin monitoreo · 67.141 muestras')).toBeInTheDocument()
    expect(screen.getByText('−3,2 % vs. periodo anterior')).toBeInTheDocument()
    // El valor exacto queda disponible en el title
    expect(screen.getByTitle('5.630.566')).toBeInTheDocument()
  })

  it('colorea la disponibilidad según el nivel', () => {
    expect(buildKpis({ ...summary, availability_pct: 99.5 }).find((k) => k.label === 'Disponibilidad')?.tone).toBe('good')
    expect(buildKpis({ ...summary, availability_pct: 97 }).find((k) => k.label === 'Disponibilidad')?.tone).toBe('warn')
    expect(buildKpis({ ...summary, availability_pct: 80 }).find((k) => k.label === 'Disponibilidad')?.tone).toBe('bad')
  })

  it('indica cuando no hay periodo anterior', () => {
    render(<KpiGrid summary={{ ...summary, change_pct_vs_previous_period: null }} />)
    expect(screen.getByText('sin periodo anterior')).toBeInTheDocument()
  })
})
