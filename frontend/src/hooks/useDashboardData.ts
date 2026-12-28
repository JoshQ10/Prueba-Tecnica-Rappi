import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { api } from '../api'
import { useFilters } from '../state/filters'

export function useDataRange() {
  return useQuery({ queryKey: ['data-range'], queryFn: () => api.dataRange(), staleTime: Infinity })
}

/** Rango efectivo + bandera `ready` (no se consulta nada hasta conocer /data/range). */
function useRange() {
  const { range } = useFilters()
  return { range, ready: Boolean(range.start && range.end) }
}

/** Rango + definición de incidente elegida en los filtros (umbral y duración mínima). */
function useMetricsParams() {
  const { range, ready } = useRange()
  const { filters } = useFilters()
  return {
    params: { ...range, drop_threshold: filters.dropThreshold, min_duration_s: filters.minDurationS },
    ready,
  }
}

export function useSummary() {
  const { params, ready } = useMetricsParams()
  return useQuery({
    queryKey: ['summary', params],
    queryFn: () => api.summary(params),
    enabled: ready,
    placeholderData: keepPreviousData,
  })
}

export function useTimeseries() {
  const { range, ready } = useRange()
  const { filters } = useFilters()
  const params = {
    ...range,
    interval: filters.interval === 'auto' ? undefined : filters.interval,
    agg: filters.agg,
  }
  return useQuery({
    queryKey: ['timeseries', params],
    queryFn: () => api.timeseries(params),
    enabled: ready,
    placeholderData: keepPreviousData,
  })
}

export function useDaily() {
  const { params, ready } = useMetricsParams()
  return useQuery({
    queryKey: ['daily', params],
    queryFn: () => api.daily(params),
    enabled: ready,
    placeholderData: keepPreviousData,
  })
}

export function useHourlyPattern() {
  const { range, ready } = useRange()
  return useQuery({
    queryKey: ['hourly', range],
    queryFn: () => api.hourlyPattern(range),
    enabled: ready,
    placeholderData: keepPreviousData,
  })
}

export function useIncidents() {
  const { params: metrics, ready } = useMetricsParams()
  const params = { ...metrics, limit: 500 }
  return useQuery({
    queryKey: ['incidents', params],
    queryFn: () => api.incidents(params),
    enabled: ready,
    placeholderData: keepPreviousData,
  })
}

export function useGaps() {
  const { range, ready } = useRange()
  return useQuery({
    queryKey: ['gaps', range],
    queryFn: () => api.gaps(range),
    enabled: ready,
    placeholderData: keepPreviousData,
  })
}
