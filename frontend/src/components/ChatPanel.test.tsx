import { beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderWithProviders, TEST_RANGE } from '../test/utils'

const chat = vi.fn()

vi.mock('../api', async () => {
  const { ApiError } = await import('./../api/client')
  return { api: { chat: (...args: unknown[]) => chat(...args) }, ApiError, USE_MOCKS: false }
})
vi.mock('echarts-for-react/lib/core', () => ({ default: () => <div data-testid="echart" /> }))

const { ChatPanel } = await import('./ChatPanel')
const { ApiError } = await import('../api/client')

describe('ChatPanel', () => {
  beforeEach(() => chat.mockReset())

  it('muestra preguntas sugeridas cuando no hay conversación', () => {
    renderWithProviders(<ChatPanel open onClose={() => {}} />)
    expect(screen.getByRole('button', { name: '¿Cuál fue la disponibilidad global del periodo?' })).toBeInTheDocument()
  })

  it('envía el historial y los filtros activos, y renderiza markdown, gráfico y herramientas', async () => {
    chat.mockResolvedValue({
      answer: 'La peor caída fue el **7 de febrero**.',
      tools_used: ['get_incidents'],
      chart: { type: 'bar', title: 'Caídas', points: [{ x: '2026-02-07', y: 98 }] },
    })
    const user = userEvent.setup()
    renderWithProviders(<ChatPanel open onClose={() => {}} />)

    await user.type(screen.getByLabelText('Escribe tu pregunta'), '¿Peor caída?{Enter}')

    expect(await screen.findByText('7 de febrero')).toContainHTML('strong')
    expect(chat).toHaveBeenCalledWith({
      messages: [{ role: 'user', content: '¿Peor caída?' }],
      context: { start: TEST_RANGE.start, end: TEST_RANGE.end },
    })
    expect(screen.getByText('Caídas')).toBeInTheDocument()
    expect(screen.getByTestId('echart')).toBeInTheDocument()
    expect(screen.getByText('Consultó: incidentes')).toBeInTheDocument()
    expect(screen.getByLabelText('Escribe tu pregunta')).toHaveValue('')
  })

  it('mantiene el historial en las siguientes preguntas', async () => {
    chat.mockResolvedValue({ answer: 'Respuesta uno', tools_used: [], chart: null })
    const user = userEvent.setup()
    renderWithProviders(<ChatPanel open onClose={() => {}} />)

    await user.click(screen.getByRole('button', { name: '¿Cuál fue la disponibilidad global del periodo?' }))
    await screen.findByText('Respuesta uno')
    chat.mockResolvedValue({ answer: 'Respuesta dos', tools_used: [], chart: null })
    await user.type(screen.getByLabelText('Escribe tu pregunta'), '¿Y ayer?{Enter}')
    await screen.findByText('Respuesta dos')

    expect(chat.mock.calls[1][0].messages).toEqual([
      { role: 'user', content: '¿Cuál fue la disponibilidad global del periodo?' },
      { role: 'assistant', content: 'Respuesta uno' },
      { role: 'user', content: '¿Y ayer?' },
    ])
  })

  it('explica el 503 y no envía el error como parte del historial', async () => {
    chat.mockRejectedValueOnce(new ApiError(503, 'sin api key'))
    const user = userEvent.setup()
    renderWithProviders(<ChatPanel open onClose={() => {}} />)

    await user.type(screen.getByLabelText('Escribe tu pregunta'), 'hola{Enter}')
    expect(await screen.findByRole('alert')).toHaveTextContent('El asistente no está disponible')

    chat.mockResolvedValue({ answer: 'ok', tools_used: [], chart: null })
    await user.type(screen.getByLabelText('Escribe tu pregunta'), 'otra vez{Enter}')
    await waitFor(() => expect(chat).toHaveBeenCalledTimes(2))
    expect(chat.mock.calls[1][0].messages.map((m: { role: string }) => m.role)).toEqual(['user', 'user'])
  })

  it('explica el 502 del proveedor del LLM', async () => {
    chat.mockRejectedValueOnce(new ApiError(502, 'upstream'))
    const user = userEvent.setup()
    renderWithProviders(<ChatPanel open onClose={() => {}} />)
    await user.type(screen.getByLabelText('Escribe tu pregunta'), 'hola{Enter}')
    expect(await screen.findByRole('alert')).toHaveTextContent('El proveedor del modelo de IA falló')
  })

  it('no envía mensajes vacíos y cierra con Escape', async () => {
    const onClose = vi.fn()
    const user = userEvent.setup()
    renderWithProviders(<ChatPanel open onClose={onClose} />)

    expect(screen.getByRole('button', { name: 'Enviar' })).toBeDisabled()
    await user.type(screen.getByLabelText('Escribe tu pregunta'), '   {Enter}')
    expect(chat).not.toHaveBeenCalled()

    await user.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalled()
  })
})
