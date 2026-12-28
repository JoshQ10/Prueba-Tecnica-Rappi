import { createHttpApi, createHttpClient, type AvailabilityApi } from './client'
import { createMockApi } from './mocks'

export const API_BASE_URL: string = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:8000'
export const USE_MOCKS: boolean = import.meta.env.VITE_USE_MOCKS === 'true'

export const api: AvailabilityApi = USE_MOCKS ? createMockApi() : createHttpApi(createHttpClient(API_BASE_URL))

export { ApiError } from './client'
