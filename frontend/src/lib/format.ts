import { formatInTimeZone } from 'date-fns-tz'
import { es } from 'date-fns/locale'
import { TZ } from './time'

const intFmt = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 0 })
const compactFmt = new Intl.NumberFormat('es-CO', { notation: 'compact', maximumFractionDigits: 1 })

/** 5630566 → "5.630.566" */
export function formatNumber(n: number | null | undefined): string {
  if (n === null || n === undefined || Number.isNaN(n)) return '—'
  return intFmt.format(n)
}

/** 5630566 → "5,6 M" (para ejes y espacios reducidos) */
export function formatCompact(n: number | null | undefined): string {
  if (n === null || n === undefined || Number.isNaN(n)) return '—'
  return compactFmt.format(n)
}

/** 98.734 → "98,7 %" */
export function formatPct(n: number | null | undefined, digits = 1): string {
  if (n === null || n === undefined || Number.isNaN(n)) return '—'
  return `${n.toLocaleString('es-CO', { minimumFractionDigits: digits, maximumFractionDigits: digits })} %`
}

/** Variación con signo explícito: -3.2 → "−3,2 %", 1.5 → "+1,5 %" */
export function formatSignedPct(n: number | null | undefined, digits = 1): string {
  if (n === null || n === undefined || Number.isNaN(n)) return '—'
  const sign = n > 0 ? '+' : n < 0 ? '−' : ''
  return `${sign}${formatPct(Math.abs(n), digits)}`
}

/** Segundos → texto corto legible: 45 s, 12 min, 1 h 05 min, 2 d 3 h */
export function formatDuration(totalSeconds: number | null | undefined): string {
  if (totalSeconds === null || totalSeconds === undefined || Number.isNaN(totalSeconds)) return '—'
  const s = Math.max(0, Math.round(totalSeconds))
  if (s < 60) return `${s} s`
  const minutes = Math.floor(s / 60)
  if (minutes < 60) return `${minutes} min`
  const hours = Math.floor(minutes / 60)
  const remMin = minutes % 60
  if (hours < 24) return remMin ? `${hours} h ${String(remMin).padStart(2, '0')} min` : `${hours} h`
  const days = Math.floor(hours / 24)
  const remH = hours % 24
  return remH ? `${days} d ${remH} h` : `${days} d`
}

/** Fecha/hora en hora Colombia. Patrones de date-fns. */
export function formatDateTime(iso: string | number | Date, pattern = 'dd MMM yyyy, HH:mm'): string {
  const d = iso instanceof Date ? iso : new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return formatInTimeZone(d, TZ, pattern, { locale: es })
}

/** "2026-02-07" → "sáb 07 feb" */
export function formatDay(date: string): string {
  return formatDateTime(`${date}T12:00:00-05:00`, 'EEE dd MMM')
}
