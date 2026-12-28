import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { useMutation } from '@tanstack/react-query'
import Markdown from 'react-markdown'
import { api, ApiError } from '../api'
import type { ChatChart, ChatMessage } from '../types/api'
import { useFilters } from '../state/filters'
import { formatDateTime } from '../lib/format'
import { MiniChart } from './charts/MiniChart'

export interface UiMessage extends ChatMessage {
  id: number
  chart?: ChatChart | null
  toolsUsed?: string[]
  error?: boolean
}

export const SUGGESTIONS = [
  '¿Cuál fue la disponibilidad global del periodo?',
  '¿Cuándo ocurrió la única caída diurna y cuánto duró?',
  '¿Por qué hay caídas todas las noches cerca de las 00:03?',
  'Compara las tiendas visibles por día',
]

const TOOL_LABELS: Record<string, string> = {
  get_data_range: 'rango de datos',
  get_summary: 'resumen',
  get_timeseries: 'serie temporal',
  get_daily_stats: 'estadísticas diarias',
  get_incidents: 'incidentes',
  get_gaps: 'huecos',
  compare_periods: 'comparación de periodos',
}

function errorText(err: unknown): string {
  if (err instanceof ApiError && err.status === 503) {
    return 'El asistente no está disponible en este momento (el servidor no tiene configurado el modelo de IA). El resto del dashboard funciona con normalidad.'
  }
  if (err instanceof ApiError && err.status === 502) {
    return 'El proveedor del modelo de IA falló al responder. Intenta de nuevo en unos segundos.'
  }
  return err instanceof Error ? err.message : 'No se pudo obtener respuesta.'
}

let nextId = 1

export function ChatPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { range } = useFilters()
  const [messages, setMessages] = useState<UiMessage[]>([])
  const [input, setInput] = useState('')
  const listRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const panelRef = useRef<HTMLElement>(null)

  const mutation = useMutation({
    mutationFn: (history: ChatMessage[]) => api.chat({ messages: history, context: range }),
    onSuccess: (res) =>
      setMessages((m) => [
        ...m,
        { id: nextId++, role: 'assistant', content: res.answer, chart: res.chart, toolsUsed: res.tools_used },
      ]),
    onError: (err) =>
      setMessages((m) => [...m, { id: nextId++, role: 'assistant', content: errorText(err), error: true }]),
  })

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' })
  }, [messages, mutation.isPending])

  useEffect(() => {
    // inert evita que el foco del teclado entre al panel cuando está oculto
    panelRef.current?.toggleAttribute('inert', !open)
    if (open) inputRef.current?.focus()
  }, [open])

  const send = (text: string) => {
    const content = text.trim()
    if (!content || mutation.isPending) return
    const userMsg: UiMessage = { id: nextId++, role: 'user', content }
    const next = [...messages, userMsg]
    setMessages(next)
    setInput('')
    // El backend es stateless: se envía todo el historial válido (sin mensajes de error).
    mutation.mutate(next.filter((m) => !m.error).map(({ role, content }) => ({ role, content })))
  }

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    send(input)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      send(input)
    }
    if (e.key === 'Escape') onClose()
  }

  return (
    <aside
      ref={panelRef}
      aria-label="Asistente de disponibilidad"
      aria-hidden={!open}
      className={`fixed inset-y-0 right-0 z-40 flex w-full max-w-md flex-col border-l border-stone-200 bg-stone-50 shadow-2xl transition-transform duration-200 ${
        open ? 'translate-x-0' : 'pointer-events-none translate-x-full'
      }`}
    >
      <header className="flex items-center justify-between border-b border-stone-200 bg-white px-4 py-3">
        <div>
          <h2 className="font-semibold">Asistente de disponibilidad</h2>
          {range.start && range.end && (
            <p className="text-xs text-stone-500">
              Contexto: {formatDateTime(range.start, 'dd MMM HH:mm')} → {formatDateTime(range.end, 'dd MMM HH:mm')}
            </p>
          )}
        </div>
        <div className="flex items-center gap-1">
          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => setMessages([])}
              className="rounded-lg px-2 py-1 text-xs text-stone-500 hover:bg-stone-100"
            >
              Nueva conversación
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar asistente"
            className="rounded-lg p-1.5 text-stone-500 hover:bg-stone-100"
          >
            ✕
          </button>
        </div>
      </header>

      <div ref={listRef} className="flex-1 space-y-3 overflow-y-auto px-4 py-4" aria-live="polite">
        {messages.length === 0 && (
          <div className="space-y-3">
            <p className="text-sm text-stone-600">
              Pregúntame sobre la disponibilidad de tiendas en el periodo filtrado. Respondo con los mismos datos del
              dashboard.
            </p>
            <ul className="flex flex-col gap-2">
              {SUGGESTIONS.map((s) => (
                <li key={s}>
                  <button
                    type="button"
                    onClick={() => send(s)}
                    className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-left text-sm hover:border-rappi-200 hover:bg-rappi-50"
                  >
                    {s}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {messages.map((m) =>
          m.role === 'user' ? (
            <div key={m.id} className="flex justify-end">
              <p className="max-w-[85%] rounded-2xl rounded-br-sm bg-rappi-500 px-3 py-2 text-sm whitespace-pre-wrap text-white">
                {m.content}
              </p>
            </div>
          ) : (
            <div key={m.id} className="flex justify-start">
              <div
                className={`max-w-[92%] rounded-2xl rounded-bl-sm border px-3 py-2 text-sm ${
                  m.error ? 'border-red-200 bg-red-50 text-red-800' : 'border-stone-200 bg-white'
                }`}
                role={m.error ? 'alert' : undefined}
              >
                <div className="chat-md">
                  <Markdown>{m.content}</Markdown>
                </div>
                {m.chart && m.chart.points.length > 0 && <MiniChart chart={m.chart} />}
                {m.toolsUsed && m.toolsUsed.length > 0 && (
                  <p className="mt-1.5 text-[11px] text-stone-400">
                    Consultó: {m.toolsUsed.map((t) => TOOL_LABELS[t] ?? t).join(', ')}
                  </p>
                )}
              </div>
            </div>
          ),
        )}

        {mutation.isPending && (
          <div className="flex justify-start" role="status">
            <span className="rounded-2xl rounded-bl-sm border border-stone-200 bg-white px-3 py-2 text-sm text-stone-500">
              <span className="inline-flex gap-1">
                <span className="animate-bounce">•</span>
                <span className="animate-bounce [animation-delay:120ms]">•</span>
                <span className="animate-bounce [animation-delay:240ms]">•</span>
              </span>
              <span className="sr-only">El asistente está escribiendo</span>
            </span>
          </div>
        )}
      </div>

      <form onSubmit={onSubmit} className="border-t border-stone-200 bg-white p-3">
        <div className="flex items-end gap-2">
          <label htmlFor="chat-input" className="sr-only">
            Escribe tu pregunta
          </label>
          <textarea
            id="chat-input"
            ref={inputRef}
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Escribe tu pregunta…"
            className="field max-h-32 min-h-[38px] flex-1 resize-none"
          />
          <button
            type="submit"
            disabled={!input.trim() || mutation.isPending}
            className="rounded-lg bg-rappi-500 px-3 py-2 text-sm font-medium text-white hover:bg-rappi-600 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Enviar
          </button>
        </div>
        <p className="mt-1 text-[11px] text-stone-400">Enter para enviar · Shift+Enter para salto de línea</p>
      </form>
    </aside>
  )
}
