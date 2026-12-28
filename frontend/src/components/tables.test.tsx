import { describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { DailyTable, IncidentsTable } from './tables'
import type { DailyStat, Incident } from '../types/api'

const day = (date: string, avg: number, availability_pct: number): DailyStat => ({
  date,
  avg,
  min: 0,
  max: avg * 2,
  availability_pct,
  incidents_count: 0,
  downtime_s: 0,
  coverage_pct: 75,
})

const firstColumn = () =>
  screen
    .getAllByRole('row')
    .slice(1)
    .map((r) => within(r).getAllByRole('cell')[0].textContent)

describe('DailyTable', () => {
  const rows = [day('2026-02-02', 300, 99.5), day('2026-02-01', 100, 90), day('2026-02-03', 200, 96)]

  it('ordena por fecha ascendente por defecto', () => {
    render(<DailyTable rows={rows} />)
    expect(firstColumn()).toEqual(['dom 01 feb', 'lun 02 feb', 'mar 03 feb'])
  })

  it('ordena al hacer clic en un encabezado y alterna la dirección', async () => {
    const user = userEvent.setup()
    render(<DailyTable rows={rows} />)
    const header = screen.getByRole('button', { name: /Promedio/ })

    await user.click(header)
    expect(firstColumn()).toEqual(['lun 02 feb', 'mar 03 feb', 'dom 01 feb'])
    expect(screen.getByRole('columnheader', { name: /Promedio/ })).toHaveAttribute('aria-sort', 'descending')

    await user.click(header)
    expect(firstColumn()).toEqual(['dom 01 feb', 'mar 03 feb', 'lun 02 feb'])
  })
})

describe('IncidentsTable', () => {
  const incidents: Incident[] = [
    { start: '2026-02-03T18:20:00-05:00', end: '2026-02-03T18:34:00-05:00', duration_s: 840, min_value: 10, baseline: 100, drop_pct: 66 },
    { start: '2026-02-07T07:50:00-05:00', end: '2026-02-07T08:08:00-05:00', duration_s: 1080, min_value: 1, baseline: 100, drop_pct: 98.1 },
  ]

  it('muestra primero la caída más fuerte y permite seleccionar una fila', async () => {
    const user = userEvent.setup()
    const onSelect = vi.fn()
    render(<IncidentsTable rows={incidents} onSelect={onSelect} />)

    const rows = screen.getAllByRole('row').slice(1)
    expect(rows[0]).toHaveTextContent('−98,1 %')

    await user.click(rows[0])
    expect(onSelect).toHaveBeenCalledWith(incidents[1])
  })
})
