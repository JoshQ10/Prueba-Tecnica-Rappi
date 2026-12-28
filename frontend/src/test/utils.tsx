import type { ReactElement, ReactNode } from 'react'
import { render } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { FiltersProvider } from '../state/filters'
import type { DataRange } from '../types/api'

export const TEST_RANGE: DataRange = {
  start: '2026-02-01T06:11:20-05:00',
  end: '2026-02-11T15:00:00-05:00',
  rows: 67141,
  sampling_seconds: 10,
}

export function renderWithProviders(ui: ReactElement, { dataRange = TEST_RANGE }: { dataRange?: DataRange } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <FiltersProvider dataRange={dataRange}>{children}</FiltersProvider>
    </QueryClientProvider>
  )
  return render(ui, { wrapper: Wrapper })
}
