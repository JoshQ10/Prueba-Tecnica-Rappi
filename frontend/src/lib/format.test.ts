import { describe, expect, it } from 'vitest'
import {
  formatCompact,
  formatDateTime,
  formatDay,
  formatDuration,
  formatNumber,
  formatPct,
  formatSignedPct,
} from './format'

describe('formatNumber', () => {
  it('usa separador de miles es-CO', () => {
    expect(formatNumber(5630566)).toBe('5.630.566')
  })
  it('devuelve guion para valores vacíos', () => {
    expect(formatNumber(null)).toBe('—')
    expect(formatNumber(undefined)).toBe('—')
    expect(formatNumber(Number.NaN)).toBe('—')
  })
})

describe('formatCompact', () => {
  it('abrevia millones y miles', () => {
    expect(formatCompact(5630566)).toMatch(/^5,6\sM/)
    expect(formatCompact(40401)).toMatch(/^40,4\s?(k|mil)/)
  })
})

describe('formatPct / formatSignedPct', () => {
  it('formatea con coma decimal', () => {
    expect(formatPct(98.734)).toBe('98,7 %')
    expect(formatPct(98.734, 2)).toBe('98,73 %')
  })
  it('añade signo explícito', () => {
    expect(formatSignedPct(1.5)).toBe('+1,5 %')
    expect(formatSignedPct(-3.2)).toBe('−3,2 %')
    expect(formatSignedPct(0)).toBe('0,0 %')
    expect(formatSignedPct(null)).toBe('—')
  })
})

describe('formatDuration', () => {
  it.each([
    [45, '45 s'],
    [60, '1 min'],
    [720, '12 min'],
    [3600, '1 h'],
    [3900, '1 h 05 min'],
    [86400, '1 d'],
    [190000, '2 d 4 h'],
  ])('%i s → %s', (input, expected) => {
    expect(formatDuration(input)).toBe(expected)
  })
  it('no admite negativos', () => {
    expect(formatDuration(-5)).toBe('0 s')
  })
})

describe('formatDateTime', () => {
  it('muestra la hora de Colombia sin importar la zona del navegador', () => {
    // 11:11:20 UTC = 06:11:20 en Bogotá
    expect(formatDateTime('2026-02-01T11:11:20Z', 'yyyy-MM-dd HH:mm:ss')).toBe('2026-02-01 06:11:20')
  })
  it('usa nombres en español', () => {
    expect(formatDay('2026-02-07')).toMatch(/^sáb 07 feb/)
  })
  it('tolera fechas inválidas', () => {
    expect(formatDateTime('no-es-fecha')).toBe('—')
  })
})
