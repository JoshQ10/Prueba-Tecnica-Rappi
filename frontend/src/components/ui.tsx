import type { ReactNode } from 'react'
import { ApiError } from '../api'

export function Card({
  title,
  subtitle,
  actions,
  children,
  className = '',
}: {
  title?: ReactNode
  subtitle?: ReactNode
  actions?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section className={`rounded-2xl border border-stone-200 bg-white p-4 shadow-xs sm:p-5 ${className}`}>
      {(title || actions) && (
        <header className="mb-3 flex flex-wrap items-start justify-between gap-2">
          <div>
            {title && <h2 className="text-base font-semibold text-ink">{title}</h2>}
            {subtitle && <p className="mt-0.5 text-sm text-stone-500">{subtitle}</p>}
          </div>
          {actions}
        </header>
      )}
      {children}
    </section>
  )
}

export function Spinner({ label = 'Cargando…' }: { label?: string }) {
  return (
    <div role="status" className="flex items-center justify-center gap-2 py-10 text-sm text-stone-500">
      <span className="size-4 animate-spin rounded-full border-2 border-stone-300 border-t-rappi-500" />
      {label}
    </div>
  )
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const message =
    error instanceof ApiError || error instanceof Error ? error.message : 'Ocurrió un error inesperado.'
  return (
    <div role="alert" className="flex flex-col items-center gap-2 py-8 text-center text-sm">
      <p className="font-medium text-red-700">No se pudieron cargar los datos</p>
      <p className="max-w-md text-stone-500">{message}</p>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="mt-1 rounded-lg border border-stone-300 px-3 py-1 text-stone-700 hover:bg-stone-50"
        >
          Reintentar
        </button>
      )}
    </div>
  )
}

export function EmptyState({ children = 'Sin datos para el periodo seleccionado.' }: { children?: ReactNode }) {
  return <p className="py-10 text-center text-sm text-stone-500">{children}</p>
}

/** Renderiza carga / error / vacío / contenido de una consulta de TanStack Query. */
export function QueryView<T>({
  query,
  isEmpty,
  children,
  empty,
}: {
  query: { data: T | undefined; isPending: boolean; isError: boolean; error: unknown; refetch: () => unknown; isFetching?: boolean }
  isEmpty?: (data: T) => boolean
  children: (data: T) => ReactNode
  empty?: ReactNode
}) {
  if (query.isError && query.data === undefined) return <ErrorState error={query.error} onRetry={() => query.refetch()} />
  if (query.isPending || query.data === undefined) return <Spinner />
  if (isEmpty?.(query.data)) return <EmptyState>{empty}</EmptyState>
  return (
    <div className={`transition-opacity ${query.isFetching ? 'opacity-60' : ''}`} aria-busy={query.isFetching}>
      {children(query.data)}
    </div>
  )
}
