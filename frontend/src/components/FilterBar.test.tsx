import { describe, expect, it } from 'vitest'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { FilterBar } from './FilterBar'
import { TEST_RANGE, renderWithProviders } from '../test/utils'

describe('FilterBar', () => {
  it('inicia con el rango completo', () => {
    renderWithProviders(<FilterBar dataRange={TEST_RANGE} />)
    expect(screen.getByLabelText('Desde')).toHaveValue('2026-02-01T06:11')
    expect(screen.getByLabelText('Hasta')).toHaveValue('2026-02-11T15:00')
    expect(screen.getByRole('button', { name: 'Todo' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('aplica el preset "Últimas 24 h"', async () => {
    const user = userEvent.setup()
    renderWithProviders(<FilterBar dataRange={TEST_RANGE} />)
    await user.click(screen.getByRole('button', { name: 'Últimas 24 h' }))
    expect(screen.getByLabelText('Desde')).toHaveValue('2026-02-10T15:00')
  })

  it('"Por día" muestra el selector de día y cambia el rango', async () => {
    const user = userEvent.setup()
    renderWithProviders(<FilterBar dataRange={TEST_RANGE} />)
    await user.click(screen.getByRole('button', { name: 'Por día' }))
    const select = screen.getByLabelText('Día')
    expect(select.querySelectorAll('option')).toHaveLength(11)

    await user.selectOptions(select, '2026-02-07')
    expect(screen.getByLabelText('Desde')).toHaveValue('2026-02-07T00:00')
    expect(screen.getByLabelText('Hasta')).toHaveValue('2026-02-07T23:59')
  })

  it('restablece los filtros', async () => {
    const user = userEvent.setup()
    renderWithProviders(<FilterBar dataRange={TEST_RANGE} />)
    await user.click(screen.getByRole('button', { name: 'Último día' }))
    await user.selectOptions(screen.getByLabelText('Umbral de caída'), '0.9')
    await user.click(screen.getByRole('button', { name: 'Restablecer' }))
    expect(screen.getByLabelText('Desde')).toHaveValue('2026-02-01T06:11')
    expect(screen.getByLabelText('Umbral de caída')).toHaveValue('0.5')
  })
})
