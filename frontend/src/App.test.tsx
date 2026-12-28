import { describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

// Prueba de humo: la app completa contra la API simulada (sin red). ECharts se reemplaza
// porque jsdom no tiene canvas; las opciones de los gráficos se prueban en charts.test.ts.
vi.mock('./api', async () => {
  const { createMockApi } = await import('./api/mocks')
  const { ApiError } = await import('./api/client')
  return { api: createMockApi(), ApiError, USE_MOCKS: true }
})
vi.mock('echarts-for-react/lib/core', () => ({ default: () => <div data-testid="echart" /> }))

const { default: App } = await import('./App')

function renderApp() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <App />
    </QueryClientProvider>,
  )
}

describe('App', () => {
  it('carga KPIs, gráficos y tablas desde la API', async () => {
    renderApp()
    expect(await screen.findByText('Tiendas visibles (último dato)', {}, { timeout: 3000 })).toBeInTheDocument()
    expect(screen.getByText('Datos de demostración')).toBeInTheDocument()
    await waitFor(() => expect(screen.getAllByTestId('echart')).toHaveLength(2))
    expect(await screen.findByRole('table', { name: 'Estadísticas por día' })).toBeInTheDocument()
    expect(await screen.findByRole('table', { name: /Incidentes/ })).toBeInTheDocument()
  })

  it('cambia a la pestaña de huecos', async () => {
    const user = userEvent.setup()
    renderApp()
    await user.click(await screen.findByRole('tab', { name: /Huecos/ }))
    expect(await screen.findByRole('table', { name: /Huecos de datos/ })).toBeInTheDocument()
  })

  it('al hacer clic en un incidente acerca el rango a su alrededor', async () => {
    const user = userEvent.setup()
    renderApp()
    const table = await screen.findByRole('table', { name: /Incidentes/ })
    const firstRow = within(table).getAllByRole('row')[1]
    await user.click(firstRow)
    // La primera fila (mayor caída) es la nocturna del 3 feb 00:03–00:06 → rango ±1 h
    expect(screen.getByLabelText('Desde')).toHaveValue('2026-02-02T23:03')
    expect(screen.getByLabelText('Hasta')).toHaveValue('2026-02-03T01:06')
  })

  it('el umbral de caída recalcula los KPIs, no sólo la tabla de incidentes', async () => {
    const user = userEvent.setup()
    renderApp()
    const incidentsKpi = async () =>
      (await screen.findByText('Incidentes', { selector: 'dt' })).nextElementSibling as HTMLElement
    await waitFor(async () => expect(await incidentsKpi()).toHaveTextContent('10'))

    await user.selectOptions(screen.getByLabelText('Umbral de caída'), '0.9')

    await waitFor(async () => expect(await incidentsKpi()).toHaveTextContent('9'))
    expect(await screen.findByRole('tab', { name: 'Incidentes (9)' })).toBeInTheDocument()
  })

  it('abre el asistente', async () => {
    const user = userEvent.setup()
    renderApp()
    await user.click(screen.getByRole('button', { name: 'Preguntar al asistente' }))
    expect(await screen.findByRole('complementary', { name: 'Asistente de disponibilidad' })).toBeInTheDocument()
  })
})
