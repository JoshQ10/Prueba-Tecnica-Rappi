import type {
  ChatRequest,
  ChatResponse,
  DailyStat,
  DataRange,
  Gap,
  HealthResponse,
  HourlyCell,
  Incident,
  IncidentParams,
  MetricsParams,
  RangeParams,
  Summary,
  Timeseries,
  TimeseriesParams,
} from '../types/api'

export class ApiError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

type QueryValue = string | number | undefined | null

/** Construye `?a=1&b=2` omitiendo valores vacíos. */
export function buildQuery(params: Record<string, QueryValue> = {}): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue
    search.set(key, String(value))
  }
  const qs = search.toString()
  return qs ? `?${qs}` : ''
}

/** Extrae un mensaje legible del cuerpo de error `{ detail }` de FastAPI (string o lista de errores 422). */
function errorMessage(status: number, body: unknown): string {
  if (body && typeof body === 'object' && 'detail' in body) {
    const detail = (body as { detail: unknown }).detail
    if (typeof detail === 'string') return detail
    if (Array.isArray(detail)) {
      return detail
        .map((d) => (d && typeof d === 'object' && 'msg' in d ? String(d.msg) : String(d)))
        .join('; ')
    }
  }
  return `Error ${status} al consultar la API`
}

export interface HttpClient {
  get<T>(path: string, params?: Record<string, QueryValue>): Promise<T>
  post<T>(path: string, body: unknown): Promise<T>
}

export function createHttpClient(baseUrl: string, fetchImpl: typeof fetch = fetch): HttpClient {
  const root = baseUrl.replace(/\/+$/, '')

  async function request<T>(path: string, init?: RequestInit): Promise<T> {
    let res: Response
    try {
      res = await fetchImpl(`${root}${path}`, {
        ...init,
        headers: { Accept: 'application/json', ...(init?.headers ?? {}) },
      })
    } catch {
      throw new ApiError(0, 'No se pudo conectar con el servidor. Verifica que el backend esté en línea.')
    }
    const body: unknown = await res.json().catch(() => null)
    if (!res.ok) throw new ApiError(res.status, errorMessage(res.status, body))
    return body as T
  }

  return {
    get: (path, params) => request(`${path}${buildQuery(params)}`),
    post: (path, body) =>
      request(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
  }
}

/** Interfaz de la API que usa la app; la implementan el cliente HTTP real y los mocks. */
export interface AvailabilityApi {
  health(): Promise<HealthResponse>
  dataRange(): Promise<DataRange>
  summary(p: MetricsParams): Promise<Summary>
  timeseries(p: TimeseriesParams): Promise<Timeseries>
  daily(p: MetricsParams): Promise<DailyStat[]>
  hourlyPattern(p: RangeParams): Promise<HourlyCell[]>
  incidents(p: IncidentParams): Promise<Incident[]>
  gaps(p: RangeParams): Promise<Gap[]>
  chat(req: ChatRequest): Promise<ChatResponse>
}

const V1 = '/api/v1'

export function createHttpApi(http: HttpClient): AvailabilityApi {
  return {
    health: () => http.get(`${V1}/health`),
    dataRange: () => http.get(`${V1}/data/range`),
    summary: (p) => http.get(`${V1}/metrics/summary`, { ...p }),
    timeseries: (p) => http.get(`${V1}/metrics/timeseries`, { ...p }),
    daily: (p) => http.get(`${V1}/metrics/daily`, { ...p }),
    hourlyPattern: (p) => http.get(`${V1}/metrics/hourly-pattern`, { ...p }),
    incidents: (p) => http.get(`${V1}/incidents`, { ...p }),
    gaps: (p) => http.get(`${V1}/gaps`, { ...p }),
    chat: (req) => http.post(`${V1}/chat`, req),
  }
}
