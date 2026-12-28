import { describe, expect, it } from 'vitest'
import { buildTimeseriesOption } from './TimeSeriesChart'
import { buildHeatmapOption } from './HourlyHeatmap'
import { buildMiniChartOption } from './MiniChart'
import type { Incident, Timeseries } from '../../types/api'

type AnySeries = { data: unknown[]; markArea?: { data: unknown[] }; connectNulls?: boolean; type?: string }

describe('buildTimeseriesOption', () => {
  const ts: Timeseries = {
    interval: '5min',
    agg: 'mean',
    points: [
      { timestamp: '2026-02-01T06:15:00-05:00', value: 100 },
      { timestamp: '2026-02-01T06:20:00-05:00', value: null },
      { timestamp: '2026-02-01T06:25:00-05:00', value: 120 },
    ],
  }
  const incident: Incident = {
    start: '2026-02-01T06:20:00-05:00',
    end: '2026-02-01T06:22:00-05:00',
    duration_s: 120,
    min_value: 10,
    baseline: 100,
    drop_pct: 90,
  }

  it('convierte timestamps a epoch y mantiene los nulls sin conectar', () => {
    const series = (buildTimeseriesOption(ts).series as AnySeries[])[0]
    expect(series.data).toEqual([
      [Date.parse('2026-02-01T11:15:00Z'), 100],
      [Date.parse('2026-02-01T11:20:00Z'), null],
      [Date.parse('2026-02-01T11:25:00Z'), 120],
    ])
    expect(series.connectNulls).toBe(false)
    expect(series.markArea).toBeUndefined()
  })

  it('marca los incidentes como áreas', () => {
    const series = (buildTimeseriesOption(ts, [incident]).series as AnySeries[])[0]
    expect(series.markArea?.data).toHaveLength(1)
  })
})

describe('buildHeatmapOption', () => {
  it('ordena los días y mapea [hora, índiceDía, valor]', () => {
    const opt = buildHeatmapOption([
      { date: '2026-02-02', hour: 7, avg: 50 },
      { date: '2026-02-01', hour: 8, avg: 100 },
    ])
    const series = (opt.series as AnySeries[])[0]
    expect(series.data).toEqual([
      [7, 1, 50],
      [8, 0, 100],
    ])
    expect((opt.visualMap as { max: number }).max).toBe(100)
  })
})

describe('buildMiniChartOption', () => {
  it('usa el tipo pedido por el backend', () => {
    const opt = buildMiniChartOption({ type: 'bar', title: 't', points: [{ x: '2026-02-01', y: 3 }] })
    const series = (opt.series as AnySeries[])[0]
    expect(series.type).toBe('bar')
    expect(series.data).toEqual([3])
  })
})
