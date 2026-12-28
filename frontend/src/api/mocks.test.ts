import { describe, expect, it } from 'vitest'
import {
  autoInterval,
  mockChat,
  mockDaily,
  mockGaps,
  mockHourly,
  mockIncidents,
  mockSeries,
  mockSummary,
  mockTimeseries,
  MOCK_END,
  MOCK_START,
} from './mocks'

const ISO_OFFSET = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}-05:00$/

describe('serie simulada', () => {
  it('respeta el rango del dataset real y el hueco nocturno', () => {
    const s = mockSeries()
    expect(s[0].t).toBe(MOCK_START)
    // paso de 1 min desde 06:11:20 → el último punto cae dentro del último minuto
    expect(MOCK_END - s.at(-1)!.t).toBeLessThan(60_000)
    const gaps = mockGaps({})
    expect(gaps.some((g) => g.start.includes('T00:05') && g.end.includes('T06:1'))).toBe(true)
  })
})

describe('autoInterval', () => {
  it('elige el menor intervalo con ≤ 2000 puntos', () => {
    expect(autoInterval(0, 60 * 60_000)).toBe('1min')
    expect(autoInterval(MOCK_START, MOCK_END)).toBe('15min')
  })
})

describe('respuestas con forma de contrato', () => {
  it('timeseries: puntos ISO con nulls en los huecos', () => {
    const ts = mockTimeseries({ interval: '15min' })
    expect(ts.interval).toBe('15min')
    expect(ts.points[0].timestamp).toMatch(ISO_OFFSET)
    expect(ts.points.some((p) => p.value === null)).toBe(true)
  })

  it('timeseries diaria agrupa por día de Bogotá', () => {
    const ts = mockTimeseries({ interval: '1d', agg: 'max' })
    expect(ts.points).toHaveLength(11)
    expect(ts.points[0].timestamp).toBe('2026-02-01T00:00:00-05:00')
  })

  it('summary', () => {
    const s = mockSummary({})
    expect(s.max).toBeGreaterThan(s.avg)
    expect(s.min).toBeLessThan(s.avg)
    expect(s.availability_pct).toBeGreaterThan(90)
    expect(s.incidents_count).toBe(mockIncidents({}).length)
    expect(s.min_at).toMatch(ISO_OFFSET)
  })

  it('summary vacío fuera de rango', () => {
    const s = mockSummary({ start: '2030-01-01T00:00:00-05:00' })
    expect(s.avg).toBe(0)
    expect(s.change_pct_vs_previous_period).toBeNull()
  })

  it('incidents respeta el umbral y el rango', () => {
    const all = mockIncidents({ drop_threshold: 0.5 })
    const strict = mockIncidents({ drop_threshold: 0.9 })
    expect(all.length).toBeGreaterThan(strict.length)
    expect(strict.every((i) => i.drop_pct >= 90)).toBe(true)
    expect(all).toHaveLength(10) // como el backend real: 9 nocturnas + 1 diurna
    const feb10 = mockIncidents({ start: '2026-02-10T06:00:00-05:00', end: '2026-02-10T23:59:59-05:00' })
    expect(feb10).toHaveLength(1)
    expect(feb10[0].start).toBe('2026-02-10T15:29:00-05:00')
  })

  it('incidents respeta la duración mínima', () => {
    // las nocturnas duran 3 min; sólo la diurna (13 min) supera 5 min
    const long = mockIncidents({ min_duration_s: 300 })
    expect(long).toHaveLength(1)
    expect(long[0].start).toBe('2026-02-10T15:29:00-05:00')
  })

  it('summary y daily usan la misma definición de incidente', () => {
    const def = { drop_threshold: 0.9, min_duration_s: 60 }
    expect(mockSummary({}).incidents_count).toBe(10)
    expect(mockSummary(def).incidents_count).toBe(9) // la diurna (−71 %) no llega al 90 %
    expect(mockSummary(def).availability_pct).toBeGreaterThan(mockSummary({}).availability_pct)
    const feb10 = (p: object) => mockDaily(p).find((d) => d.date === '2026-02-10')!
    expect(feb10({}).incidents_count).toBe(2)
    expect(feb10(def).incidents_count).toBe(1)
  })

  it('daily y hourly', () => {
    const daily = mockDaily({})
    expect(daily).toHaveLength(11)
    expect(daily[0].date).toBe('2026-02-01')
    expect(daily.every((d) => d.coverage_pct <= 100)).toBe(true)
    const hourly = mockHourly({ start: '2026-02-03T00:00:00-05:00', end: '2026-02-03T23:59:59-05:00' })
    expect(hourly.every((c) => c.date === '2026-02-03' && c.hour >= 0 && c.hour < 24)).toBe(true)
  })
})

describe('mockChat', () => {
  const ask = (content: string) => mockChat({ messages: [{ role: 'user', content }] })

  it('responde sobre caídas sin gráfico (como el backend)', () => {
    const r = ask('¿Cuál fue la peor caída?')
    expect(r.tools_used).toContain('get_incidents')
    expect(r.chart).toBeNull()
  })
  it('responde sobre días con gráfico de barras', () => {
    const r = ask('compara los días')
    expect(r.tools_used).toContain('get_daily_stats')
    expect(r.chart?.type).toBe('bar')
  })
  it('responde con resumen', () => {
    expect(ask('dame un resumen').tools_used).toContain('get_summary')
  })
  it('tiene respuesta por defecto', () => {
    expect(ask('hola').answer).toMatch(/Modo demo/)
  })
})
