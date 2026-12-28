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

export function useSummary() {
  const { range, ready } = useRange()
  return useQuery({
    queryKey: ['summary', range],
    queryFn: () => api.summary(range),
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
  const { range, ready } = useRange()
  return useQuery({
    queryKey: ['daily', range],
    queryFn: () => api.daily(range),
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
  const { range, ready } = useRange()
  const { filters } = useFilters()
  const params = {
    ...range,
    drop_threshold: filters.dropThreshold,
    min_duration_s: filters.minDurationS,
    limit: 500,
  }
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
