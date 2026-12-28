import { describe, expect, it } from 'vitest'
import {
  bogotaHour,
  daysBetween,
  fromInputValue,
  resolvePreset,
  startOfBogotaDay,
  toBogotaDate,
  toBogotaIso,
  toInputValue,
} from './time'

const RANGE = { start: '2026-02-01T06:11:20-05:00', end: '2026-02-11T15:00:00-05:00' }

describe('conversión a hora Colombia', () => {
  it('formatea ISO con offset -05:00', () => {
    expect(toBogotaIso(Date.parse('2026-02-01T11:11:20Z'))).toBe('2026-02-01T06:11:20-05:00')
  })
  it('obtiene fecha y hora locales, incluso cerca de medianoche UTC', () => {
    const ms = Date.parse('2026-02-02T03:30:00Z') // 22:30 del 1 feb en Bogotá
    expect(toBogotaDate(ms)).toBe('2026-02-01')
    expect(bogotaHour(ms)).toBe(22)
  })
  it('calcula el inicio del día en Bogotá', () => {
    const ms = Date.parse('2026-02-02T03:30:00Z')
    expect(toBogotaIso(startOfBogotaDay(ms))).toBe('2026-02-01T00:00:00-05:00')
  })
})

describe('inputs datetime-local', () => {
  it('ida y vuelta', () => {
    expect(toInputValue('2026-02-01T11:11:20Z')).toBe('2026-02-01T06:11')
    expect(fromInputValue('2026-02-01T06:11')).toBe('2026-02-01T06:11:00-05:00')
    expect(fromInputValue('2026-02-01T06:11:45')).toBe('2026-02-01T06:11:45-05:00')
  })
  it('rechaza valores inválidos', () => {
    expect(fromInputValue('')).toBeUndefined()
    expect(fromInputValue('01/02/2026')).toBeUndefined()
  })
})

describe('daysBetween', () => {
  it('incluye el primer y último día', () => {
    const days = daysBetween(RANGE.start, RANGE.end)
    expect(days[0]).toBe('2026-02-01')
    expect(days.at(-1)).toBe('2026-02-11')
    expect(days).toHaveLength(11)
  })
})

describe('resolvePreset', () => {
  it('"Todo" devuelve el rango completo', () => {
    expect(resolvePreset('all', RANGE)).toEqual(RANGE)
  })
  it('"Último día" va desde la medianoche del último día', () => {
    expect(resolvePreset('last-day', RANGE)).toEqual({ start: '2026-02-11T00:00:00-05:00', end: RANGE.end })
  })
  it('"Últimas 24 h" resta 24 horas al final', () => {
    expect(resolvePreset('last-24h', RANGE)).toEqual({ start: '2026-02-10T15:00:00-05:00', end: RANGE.end })
  })
  it('"Por día" cubre el día elegido completo', () => {
    expect(resolvePreset('day', RANGE, '2026-02-07')).toEqual({
      start: '2026-02-07T00:00:00-05:00',
      end: '2026-02-07T23:59:59-05:00',
    })
  })
  it('"Por día" recorta al rango disponible', () => {
    expect(resolvePreset('day', RANGE, '2026-02-01').start).toBe(RANGE.start)
    expect(resolvePreset('day', RANGE, '2026-02-11').end).toBe(RANGE.end)
  })
})
