import { describe, expect, it, vi } from 'vitest'
import { ApiError, buildQuery, createHttpApi, createHttpClient } from './client'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

describe('buildQuery', () => {
  it('omite valores vacíos y codifica el offset', () => {
    expect(buildQuery({ start: '2026-02-01T06:00:00-05:00', end: undefined, agg: 'mean', x: '' })).toBe(
      '?start=2026-02-01T06%3A00%3A00-05%3A00&agg=mean',
    )
  })
  it('devuelve cadena vacía sin parámetros', () => {
    expect(buildQuery({})).toBe('')
  })
})

describe('createHttpApi', () => {
  it('llama a los endpoints del contrato con la URL base sin barra final', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ interval: '5min', agg: 'mean', points: [] }))
    const api = createHttpApi(createHttpClient('https://api.example.com/', fetchMock))

    await api.timeseries({ start: '2026-02-01T00:00:00-05:00', interval: '5min', agg: 'mean' })

    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe(
      'https://api.example.com/api/v1/metrics/timeseries?start=2026-02-01T00%3A00%3A00-05%3A00&interval=5min&agg=mean',
    )
    expect(init.headers.Accept).toBe('application/json')
  })

  it.each([
    ['health', '/api/v1/health'],
    ['dataRange', '/api/v1/data/range'],
    ['summary', '/api/v1/metrics/summary'],
    ['daily', '/api/v1/metrics/daily'],
    ['hourlyPattern', '/api/v1/metrics/hourly-pattern'],
    ['incidents', '/api/v1/incidents'],
    ['gaps', '/api/v1/gaps'],
  ] as const)('%s → %s', async (method, path) => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({}))
    const api = createHttpApi(createHttpClient('http://localhost:8000', fetchMock))
    await (api[method] as (p: object) => Promise<unknown>)({})
    expect(fetchMock.mock.calls[0][0]).toBe(`http://localhost:8000${path}`)
  })

  it.each(['summary', 'daily'] as const)('%s envía la definición de incidente', async (method) => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({}))
    const api = createHttpApi(createHttpClient('http://localhost:8000', fetchMock))
    await api[method]({ start: '2026-02-01T00:00:00-05:00', drop_threshold: 0.9, min_duration_s: 300 })
    const url = new URL(fetchMock.mock.calls[0][0])
    expect(url.searchParams.get('start')).toBe('2026-02-01T00:00:00-05:00')
    expect(url.searchParams.get('drop_threshold')).toBe('0.9')
    expect(url.searchParams.get('min_duration_s')).toBe('300')
  })

  it('envía el chat como POST JSON', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ answer: 'hola', tools_used: [], chart: null }))
    const api = createHttpApi(createHttpClient('http://localhost:8000', fetchMock))
    const req = { messages: [{ role: 'user' as const, content: '¿Hola?' }], context: { start: 'a', end: 'b' } }

    const res = await api.chat(req)

    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('http://localhost:8000/api/v1/chat')
    expect(init.method).toBe('POST')
    expect(init.headers['Content-Type']).toBe('application/json')
    expect(JSON.parse(init.body)).toEqual(req)
    expect(res.answer).toBe('hola')
  })
})

describe('manejo de errores', () => {
  it('convierte { detail } en ApiError con el status', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ detail: 'Chat no disponible' }, 503))
    const http = createHttpClient('http://x', fetchMock)
    await expect(http.get('/y')).rejects.toMatchObject({ name: 'ApiError', status: 503, message: 'Chat no disponible' })
  })

  it('une los mensajes de validación 422 de FastAPI', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(jsonResponse({ detail: [{ msg: 'start inválido' }, { msg: 'end inválido' }] }, 422))
    const http = createHttpClient('http://x', fetchMock)
    await expect(http.get('/y')).rejects.toThrow('start inválido; end inválido')
  })

  it('usa un mensaje genérico si el cuerpo no es JSON', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('boom', { status: 500 }))
    const http = createHttpClient('http://x', fetchMock)
    await expect(http.get('/y')).rejects.toThrow('Error 500 al consultar la API')
  })

  it('reporta error de red con status 0', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'))
    const http = createHttpClient('http://x', fetchMock)
    const err = await http.get<ApiError>('/y').catch((e: ApiError) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect(err.status).toBe(0)
  })
})
