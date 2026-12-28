// API simulada en el navegador (VITE_USE_MOCKS=true). Genera una serie sintética con la misma
// forma que el dataset real: rango 1–11 feb 2026, hueco nocturno 00:06–06:11 y algunas caídas.
// Las respuestas respetan el contrato de docs/ARQUITECTURA.md.

import type { AvailabilityApi } from './client'
import type {
  ChatRequest,
  ChatResponse,
  DailyStat,
  Gap,
  HourlyCell,
  Incident,
  IncidentParams,
  Interval,
  MetricsParams,
  RangeParams,
  Timeseries,
  TimeseriesParams,
} from '../types/api'
import { DAY_MS, HOUR_MS, bogotaHour, startOfBogotaDay, toBogotaDate, toBogotaIso } from '../lib/time'

const STEP_MS = 60_000 // los mocks muestrean cada minuto (el real es cada 10 s)
export const MOCK_START = new Date('2026-02-01T06:11:20-05:00').getTime()
export const MOCK_END = new Date('2026-02-11T15:00:00-05:00').getTime()

interface Point {
  t: number
  v: number
}

// Caídas sembradas: [inicio, minutos, fracción que queda visible]. Igual que en los datos reales:
// 9 caídas nocturnas (~00:03, > 98 %) justo antes del hueco de monitoreo y una única caída diurna.
const SEEDED_DROPS: [string, number, number][] = [
  ...['03', '04', '05', '06', '07', '08', '09', '10', '11'].map(
    (d): [string, number, number] => [`2026-02-${d}T00:03:00-05:00`, 3, 0.015],
  ),
  ['2026-02-10T15:29:00-05:00', 13, 0.3],
]

// Huecos cortos adicionales, además del nocturno
const SHORT_GAPS: [string, number][] = [
  ['2026-02-02T23:00:00-05:00', 9],
  ['2026-02-03T07:00:00-05:00', 7],
]

/** Generador pseudoaleatorio determinista (mulberry32) para que los mocks sean estables. */
function rng(seed: number) {
  return () => {
    seed |= 0
    seed = (seed + 0x6d2b79f5) | 0
    let x = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296
  }
}

/** Curva base de tiendas visibles según la hora (picos de almuerzo y cena). */
function baseline(t: number): number {
  const h = bogotaHour(t) + new Date(t).getUTCMinutes() / 60
  const lunch = Math.exp(-((h - 12.5) ** 2) / 6)
  const dinner = Math.exp(-((h - 20) ** 2) / 5)
  const morning = Math.min(1, Math.max(0, (h - 6) / 4))
  const weekday = new Date(t - 5 * HOUR_MS).getUTCDay()
  const weekend = weekday === 0 || weekday === 6 ? 0.85 : 1
  return (1_200_000 + 2_800_000 * morning + 1_400_000 * lunch + 1_100_000 * dinner) * weekend
}

function inNightGap(t: number): boolean {
  const minutesOfDay = (t - startOfBogotaDay(t)) / 60_000
  return minutesOfDay >= 6 && minutesOfDay < 6 * 60 + 11
}

let cache: Point[] | null = null

export function mockSeries(): Point[] {
  if (cache) return cache
  const rand = rng(42)
  const drops = SEEDED_DROPS.map(([s, min, keep]) => {
    const start = new Date(s).getTime()
    return { start, end: start + min * 60_000, keep }
  })
  const gaps = SHORT_GAPS.map(([s, min]) => {
    const start = new Date(s).getTime()
    return { start, end: start + min * 60_000 }
  })
  const out: Point[] = []
  for (let t = MOCK_START; t <= MOCK_END; t += STEP_MS) {
    if (inNightGap(t) || gaps.some((g) => t >= g.start && t < g.end)) continue
    let v = baseline(t) * (0.97 + rand() * 0.06)
    const drop = drops.find((d) => t >= d.start && t < d.end)
    if (drop) v *= drop.keep
    out.push({ t, v: Math.round(v) })
  }
  cache = out
  return out
}

function filterRange(points: Point[], p: RangeParams): Point[] {
  const start = p.start ? new Date(p.start).getTime() : -Infinity
  const end = p.end ? new Date(p.end).getTime() : Infinity
  return points.filter((x) => x.t >= start && x.t <= end)
}

const INTERVAL_MS: Record<Interval, number> = {
  '1min': 60_000,
  '5min': 5 * 60_000,
  '15min': 15 * 60_000,
  '1h': HOUR_MS,
  '1d': DAY_MS,
}

/** Igual que el backend: si no se indica intervalo, elige el menor que devuelva ≤ 2000 puntos. */
export function autoInterval(startMs: number, endMs: number): Interval {
  const span = Math.max(0, endMs - startMs)
  const found = (Object.keys(INTERVAL_MS) as Interval[]).find((k) => span / INTERVAL_MS[k] <= 2000)
  return found ?? '1d'
}

const bucketStart = (t: number, size: number) => startOfBogotaDay(t) + Math.floor((t - startOfBogotaDay(t)) / size) * size

function aggregate(values: number[], agg: 'mean' | 'min' | 'max'): number {
  if (agg === 'min') return Math.min(...values)
  if (agg === 'max') return Math.max(...values)
  return values.reduce((a, b) => a + b, 0) / values.length
}

export function mockTimeseries(p: TimeseriesParams): Timeseries {
  const pts = filterRange(mockSeries(), p)
  const agg = p.agg ?? 'mean'
  const startMs = p.start ? new Date(p.start).getTime() : MOCK_START
  const endMs = p.end ? new Date(p.end).getTime() : MOCK_END
  const interval = p.interval ?? autoInterval(startMs, endMs)
  const size = INTERVAL_MS[interval]
  const buckets = new Map<number, number[]>()
  for (const x of pts) {
    const k = interval === '1d' ? startOfBogotaDay(x.t) : bucketStart(x.t, size)
    const arr = buckets.get(k)
    if (arr) arr.push(x.v)
    else buckets.set(k, [x.v])
  }
  const points: Timeseries['points'] = []
  if (pts.length) {
    const first = interval === '1d' ? startOfBogotaDay(pts[0].t) : bucketStart(pts[0].t, size)
    const last = pts[pts.length - 1].t
    for (let k = first; k <= last; k += size) {
      const vals = buckets.get(k)
      points.push({ timestamp: toBogotaIso(k), value: vals ? Math.round(aggregate(vals, agg) * 10) / 10 : null })
    }
  }
  return { interval, agg, points }
}

export function mockIncidents(p: IncidentParams): Incident[] {
  const threshold = p.drop_threshold ?? 0.5
  const minDuration = p.min_duration_s ?? 60
  const start = p.start ? new Date(p.start).getTime() : -Infinity
  const end = p.end ? new Date(p.end).getTime() : Infinity
  return SEEDED_DROPS.map(([s, min, keep]) => {
    const t0 = new Date(s).getTime()
    const base = Math.round(baseline(t0))
    return {
      start: toBogotaIso(t0),
      end: toBogotaIso(t0 + min * 60_000),
      duration_s: min * 60,
      min_value: Math.round(base * keep * 0.97),
      baseline: base,
      drop_pct: Math.round((1 - keep * 0.97) * 1000) / 10,
    }
  })
    .filter((i) => {
      const t = new Date(i.start).getTime()
      return t >= start && t <= end && i.drop_pct >= threshold * 100 && i.duration_s >= minDuration
    })
    .slice(0, p.limit ?? 100)
}

export function mockGaps(p: RangeParams): Gap[] {
  const pts = filterRange(mockSeries(), p)
  const gaps: Gap[] = []
  for (let i = 1; i < pts.length; i++) {
    const delta = pts[i].t - pts[i - 1].t
    if (delta > 60_000) {
      gaps.push({ start: toBogotaIso(pts[i - 1].t), end: toBogotaIso(pts[i].t), duration_s: delta / 1000 })
    }
  }
  return gaps
}

export function mockDaily(p: MetricsParams): DailyStat[] {
  const pts = filterRange(mockSeries(), p)
  const incidents = mockIncidents({ ...p, limit: 1000 })
  const byDay = new Map<string, number[]>()
  for (const x of pts) {
    const d = toBogotaDate(x.t)
    const arr = byDay.get(d)
    if (arr) arr.push(x.v)
    else byDay.set(d, [x.v])
  }
  return [...byDay.entries()].map(([date, vals]) => {
    const dayInc = incidents.filter((i) => toBogotaDate(new Date(i.start).getTime()) === date)
    const downtime = dayInc.reduce((a, i) => a + i.duration_s, 0)
    const coveredS = vals.length * (STEP_MS / 1000)
    return {
      date,
      avg: Math.round(vals.reduce((a, b) => a + b, 0) / vals.length),
      min: Math.min(...vals),
      max: Math.max(...vals),
      availability_pct: Math.round((1 - downtime / coveredS) * 10000) / 100,
      incidents_count: dayInc.length,
      downtime_s: downtime,
      coverage_pct: Math.round((coveredS / 86400) * 10000) / 100,
    }
  })
}

export function mockHourly(p: RangeParams): HourlyCell[] {
  const pts = filterRange(mockSeries(), p)
  const cells = new Map<string, { sum: number; n: number }>()
  for (const x of pts) {
    const key = `${toBogotaDate(x.t)}|${bogotaHour(x.t)}`
    const c = cells.get(key) ?? { sum: 0, n: 0 }
    c.sum += x.v
    c.n += 1
    cells.set(key, c)
  }
  return [...cells.entries()].map(([key, c]) => {
    const [date, hour] = key.split('|')
    return { date, hour: Number(hour), avg: Math.round(c.sum / c.n) }
  })
}

export function mockSummary(p: MetricsParams) {
  const pts = filterRange(mockSeries(), p)
  const incidents = mockIncidents({ ...p, limit: 1000 })
  const gaps = mockGaps(p)
  if (!pts.length) {
    const now = toBogotaIso(MOCK_END)
    return {
      start: p.start ?? now, end: p.end ?? now, last_value: 0, avg: 0, min: 0, max: 0,
      min_at: now, max_at: now, availability_pct: 0, incidents_count: 0, total_downtime_s: 0,
      gaps_count: 0, total_gap_s: 0, change_pct_vs_previous_period: null, samples: 0,
    }
  }
  let min = pts[0], max = pts[0], sum = 0
  for (const x of pts) {
    sum += x.v
    if (x.v < min.v) min = x
    if (x.v > max.v) max = x
  }
  const downtime = incidents.reduce((a, i) => a + i.duration_s, 0)
  const covered = pts.length * (STEP_MS / 1000)
  const avg = sum / pts.length
  // Periodo anterior de igual duración
  const span = pts[pts.length - 1].t - pts[0].t
  const prev = filterRange(mockSeries(), { start: toBogotaIso(pts[0].t - span), end: toBogotaIso(pts[0].t - 1) })
  const prevAvg = prev.length ? prev.reduce((a, x) => a + x.v, 0) / prev.length : null
  return {
    start: toBogotaIso(pts[0].t),
    end: toBogotaIso(pts[pts.length - 1].t),
    last_value: pts[pts.length - 1].v,
    avg: Math.round(avg * 10) / 10,
    min: min.v,
    max: max.v,
    min_at: toBogotaIso(min.t),
    max_at: toBogotaIso(max.t),
    availability_pct: Math.round((1 - downtime / covered) * 1000) / 10,
    incidents_count: incidents.length,
    total_downtime_s: downtime,
    gaps_count: gaps.length,
    total_gap_s: gaps.reduce((a, g) => a + g.duration_s, 0),
    change_pct_vs_previous_period: prevAvg ? Math.round(((avg - prevAvg) / prevAvg) * 1000) / 10 : null,
    samples: pts.length,
  }
}

const nf = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 0 })

/** Respuestas de chat por palabras clave, sólo para demostrar la UI sin LLM. */
export function mockChat(req: ChatRequest): ChatResponse {
  const last = [...req.messages].reverse().find((m) => m.role === 'user')?.content.toLowerCase() ?? ''
  const ctx = req.context ?? {}
  if (/(ca[ií]da|incidente|peor)/.test(last)) {
    const incidents = mockIncidents({ ...ctx, limit: 100 }).sort((a, b) => b.drop_pct - a.drop_pct)
    if (!incidents.length) {
      return { answer: 'No encontré incidentes en el periodo seleccionado.', tools_used: ['get_incidents'], chart: null }
    }
    const w = incidents[0]
    return {
      answer:
        `La caída más fuerte del periodo empezó el **${w.start.slice(0, 16).replace('T', ' ')}** y duró ` +
        `**${Math.round(w.duration_s / 60)} min**: las tiendas visibles bajaron de ${nf.format(w.baseline)} a ` +
        `${nf.format(w.min_value)} (**−${w.drop_pct} %**).\n\nEn total hubo ${incidents.length} incidentes en el rango.`,
      tools_used: ['get_incidents'],
      chart: null, // el backend sólo envía gráfico para get_timeseries / get_daily_stats
    }
  }
  if (/(d[ií]a|comparar|diario)/.test(last)) {
    const days = mockDaily(ctx)
    const best = [...days].sort((a, b) => b.avg - a.avg)[0]
    const worst = [...days].sort((a, b) => a.availability_pct - b.availability_pct)[0]
    return {
      answer:
        `El día con más tiendas visibles en promedio fue **${best.date}** (${nf.format(best.avg)}). ` +
        `El de menor disponibilidad fue **${worst.date}** (${worst.availability_pct} %).`,
      tools_used: ['get_daily_stats'],
      chart: { type: 'bar', title: 'Promedio diario de tiendas visibles', points: days.map((d) => ({ x: d.date, y: d.avg })) },
    }
  }
  if (/(promedio|resumen|disponibilidad|cu[aá]ntas)/.test(last)) {
    const s = mockSummary(ctx)
    return {
      answer:
        `En el periodo hubo en promedio **${nf.format(s.avg)}** tiendas visibles (máximo ${nf.format(s.max)}). ` +
        `La disponibilidad fue de **${s.availability_pct} %** con ${s.incidents_count} incidentes.`,
      tools_used: ['get_summary'],
      chart: null,
    }
  }
  return {
    answer:
      '_(Modo demo sin backend)_ Puedo responder sobre **caídas/incidentes**, **comparación entre días** y el ' +
      '**resumen de disponibilidad** del periodo filtrado. Prueba: "¿Cuál fue la peor caída?"',
    tools_used: [],
    chart: null,
  }
}

const delay = <T,>(value: T, ms = 250) => new Promise<T>((resolve) => setTimeout(() => resolve(value), ms))

export function createMockApi(): AvailabilityApi {
  return {
    health: () => delay({ status: 'ok', dataset_loaded: true, rows: mockSeries().length }),
    dataRange: () =>
      delay({ start: toBogotaIso(MOCK_START), end: toBogotaIso(MOCK_END), rows: mockSeries().length, sampling_seconds: 60 }),
    summary: (p) => delay(mockSummary(p)),
    timeseries: (p) => delay(mockTimeseries(p)),
    daily: (p) => delay(mockDaily(p)),
    hourlyPattern: (p) => delay(mockHourly(p)),
    incidents: (p) => delay(mockIncidents(p)),
    gaps: (p) => delay(mockGaps(p)),
    chat: (req) => delay(mockChat(req), 700),
  }
}
