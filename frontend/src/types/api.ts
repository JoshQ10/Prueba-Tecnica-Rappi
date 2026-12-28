// Tipos que reflejan el contrato de docs/ARQUITECTURA.md (sección 4).
// Todas las fechas son strings ISO 8601 con offset (p. ej. 2026-02-01T06:11:20-05:00).

export type IsoDateTime = string

export interface HealthResponse {
  status: string
  dataset_loaded: boolean
  rows: number
}

export interface DataRange {
  start: IsoDateTime
  end: IsoDateTime
  rows: number
  sampling_seconds: number
}

export interface Summary {
  start: IsoDateTime
  end: IsoDateTime
  last_value: number
  avg: number
  min: number
  max: number
  min_at: IsoDateTime
  max_at: IsoDateTime
  availability_pct: number
  incidents_count: number
  total_downtime_s: number
  gaps_count: number
  total_gap_s: number
  change_pct_vs_previous_period: number | null
  samples: number
}

export const INTERVALS = ['1min', '5min', '15min', '1h', '1d'] as const
export type Interval = (typeof INTERVALS)[number]

export const AGGS = ['mean', 'min', 'max'] as const
export type Agg = (typeof AGGS)[number]

export interface TimeseriesPoint {
  timestamp: IsoDateTime
  value: number | null
}

export interface Timeseries {
  interval: Interval
  agg: Agg
  points: TimeseriesPoint[]
}

export interface DailyStat {
  date: string // YYYY-MM-DD
  avg: number
  min: number
  max: number
  availability_pct: number
  incidents_count: number
  downtime_s: number
  coverage_pct: number
}

export interface HourlyCell {
  date: string
  hour: number
  avg: number
}

export interface Incident {
  start: IsoDateTime
  end: IsoDateTime
  duration_s: number
  min_value: number
  baseline: number
  drop_pct: number
}

export interface Gap {
  start: IsoDateTime
  end: IsoDateTime
  duration_s: number
}

export interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
}

export interface ChatContext {
  start?: IsoDateTime
  end?: IsoDateTime
}

export interface ChatRequest {
  messages: ChatMessage[]
  context?: ChatContext
}

export interface ChatChart {
  type: 'line' | 'bar'
  title: string
  points: { x: string; y: number }[]
}

export interface ChatResponse {
  answer: string
  tools_used: string[]
  chart: ChatChart | null
}

// Parámetros de consulta
export interface RangeParams {
  start?: IsoDateTime
  end?: IsoDateTime
}

export interface TimeseriesParams extends RangeParams {
  interval?: Interval
  agg?: Agg
}

/** Definición de incidente: afecta /incidents, y también disponibilidad e incidentes en /metrics/summary y /metrics/daily */
export interface IncidentDefinitionParams {
  drop_threshold?: number
  min_duration_s?: number
}

export interface MetricsParams extends RangeParams, IncidentDefinitionParams {}

export interface IncidentParams extends MetricsParams {
  limit?: number
}
