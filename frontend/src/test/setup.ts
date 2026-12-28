import '@testing-library/jest-dom/vitest'
import { afterEach, vi } from 'vitest'
import { cleanup } from '@testing-library/react'

afterEach(() => cleanup())

// jsdom no implementa scrollTo en elementos
Element.prototype.scrollTo = vi.fn() as unknown as Element['scrollTo']
window.scrollTo = vi.fn() as unknown as typeof window.scrollTo
