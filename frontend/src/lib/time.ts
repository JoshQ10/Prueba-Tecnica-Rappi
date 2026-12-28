// Utilidades de tiempo. Colombia (America/Bogota) es UTC-5 todo el año (sin horario de verano),
// por eso el offset fijo es seguro y evita depender de la zona horaria del navegador.

export const TZ = 'America/Bogota'
const OFFSET_MS = -5 * 60 * 60 * 1000
export const HOUR_MS = 60 * 60 * 1000
export const DAY_MS = 24 * HOUR_MS

/** Epoch ms → "2026-02-01T06:11:20-05:00" */
export function toBogotaIso(ms: number): string {
  return `${new Date(ms + OFFSET_MS).toISOString().slice(0, 19)}-05:00`
}

/** Epoch ms → "2026-02-01" (fecha calendario en Colombia) */
export function toBogotaDate(ms: number): string {
  return new Date(ms + OFFSET_MS).toISOString().slice(0, 10)
}

/** Epoch ms → hora 0-23 en Colombia */
export function bogotaHour(ms: number): number {
  return new Date(ms + OFFSET_MS).getUTCHours()
}

/** Inicio (00:00 hora Colombia) del día que contiene `ms` */
export function startOfBogotaDay(ms: number): number {
  return Math.floor((ms + OFFSET_MS) / DAY_MS) * DAY_MS - OFFSET_MS
}

/** Valor para <input type="datetime-local"> en hora Colombia: "2026-02-01T06:11" */
export function toInputValue(iso: string): string {
  return toBogotaIso(new Date(iso).getTime()).slice(0, 16)
}

/** "2026-02-01T06:11" (hora Colombia) → ISO con offset, o undefined si es inválido */
export function fromInputValue(value: string): string | undefined {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value)
  if (!m) return undefined
  const [, y, mo, d, h, mi, s] = m
  return `${y}-${mo}-${d}T${h}:${mi}:${s ?? '00'}-05:00`
}

/** Lista de fechas (YYYY-MM-DD) entre dos instantes, ambos incluidos */
export function daysBetween(startIso: string, endIso: string): string[] {
  const out: string[] = []
  const end = new Date(endIso).getTime()
  for (let t = startOfBogotaDay(new Date(startIso).getTime()); t <= end; t += DAY_MS) {
    out.push(toBogotaDate(t))
  }
  return out
}

export type PresetId = 'all' | 'last-day' | 'last-24h' | 'day'

export const PRESETS: { id: PresetId; label: string }[] = [
  { id: 'all', label: 'Todo' },
  { id: 'last-day', label: 'Último día' },
  { id: 'last-24h', label: 'Últimas 24 h' },
  { id: 'day', label: 'Por día' },
]

/** Resuelve un preset a {start, end} dentro del rango de datos disponible. */
export function resolvePreset(
  preset: PresetId,
  range: { start: string; end: string },
  day?: string,
): { start: string; end: string } {
  const rangeStart = new Date(range.start).getTime()
  const rangeEnd = new Date(range.end).getTime()
  const clamp = (ms: number) => Math.min(Math.max(ms, rangeStart), rangeEnd)

  switch (preset) {
    case 'last-day': {
      const dayStart = startOfBogotaDay(rangeEnd)
      return { start: toBogotaIso(clamp(dayStart)), end: toBogotaIso(rangeEnd) }
    }
    case 'last-24h':
      return { start: toBogotaIso(clamp(rangeEnd - DAY_MS)), end: toBogotaIso(rangeEnd) }
    case 'day': {
      const dayStart = day ? new Date(`${day}T00:00:00-05:00`).getTime() : startOfBogotaDay(rangeEnd)
      return {
        start: toBogotaIso(clamp(dayStart)),
        end: toBogotaIso(clamp(dayStart + DAY_MS - 1000)),
      }
    }
    case 'all':
    default:
      return { start: toBogotaIso(rangeStart), end: toBogotaIso(rangeEnd) }
  }
}
