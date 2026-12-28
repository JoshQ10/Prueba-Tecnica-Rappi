import { createContext, useContext, useMemo, useState, type ReactNode } from 'react'
import type { Agg, DataRange, Interval } from '../types/api'
import { resolvePreset, type PresetId } from '../lib/time'

export interface Filters {
  preset: PresetId | 'custom'
  /** Día elegido cuando preset = 'day' (YYYY-MM-DD) */
  day?: string
  /** Rango manual cuando preset = 'custom' (ISO con offset) */
  start?: string
  end?: string
  interval: Interval | 'auto'
  agg: Agg
  dropThreshold: number
  minDurationS: number
}

export const DEFAULT_FILTERS: Filters = {
  preset: 'all',
  interval: 'auto',
  agg: 'mean',
  dropThreshold: 0.5,
  minDurationS: 60,
}

/** Rango efectivo {start, end} a partir de los filtros y el rango disponible. */
export function effectiveRange(filters: Filters, range: DataRange | undefined): { start?: string; end?: string } {
  if (!range) return {}
  if (filters.preset === 'custom') {
    return { start: filters.start ?? range.start, end: filters.end ?? range.end }
  }
  return resolvePreset(filters.preset, range, filters.day)
}

interface FiltersContextValue {
  filters: Filters
  setFilters: (patch: Partial<Filters>) => void
  reset: () => void
  /** Rango efectivo ya resuelto (vacío mientras no se conoce /data/range) */
  range: { start?: string; end?: string }
}

const FiltersContext = createContext<FiltersContextValue | null>(null)

export function FiltersProvider({ dataRange, children }: { dataRange?: DataRange; children: ReactNode }) {
  const [filters, set] = useState<Filters>(DEFAULT_FILTERS)
  const value = useMemo<FiltersContextValue>(
    () => ({
      filters,
      setFilters: (patch) => set((f) => ({ ...f, ...patch })),
      reset: () => set(DEFAULT_FILTERS),
      range: effectiveRange(filters, dataRange),
    }),
    [filters, dataRange],
  )
  return <FiltersContext.Provider value={value}>{children}</FiltersContext.Provider>
}

export function useFilters(): FiltersContextValue {
  const ctx = useContext(FiltersContext)
  if (!ctx) throw new Error('useFilters debe usarse dentro de <FiltersProvider>')
  return ctx
}
