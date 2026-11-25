import { ApiError } from '@marketplace/api-client';

/** Normaliza cualquier excepción de un manejador de eventos a un ApiError mostrable. */
export function toApiError(e: unknown): ApiError {
  return e instanceof ApiError
    ? e
    : new ApiError(0, 'NETWORK', 'Ocurrió un error inesperado. Intenta de nuevo.');
}

/** Mensaje de campo del formulario (primer error) desde un ApiError de validación. */
export const fieldError = (error: ApiError | null, name: string): string | undefined =>
  error?.fieldErrors[name]?.[0];
