import { HttpException } from '@nestjs/common';
import { ErrorCode } from '@marketplace/contracts';

/** Error de dominio/API con código estable. El filtro global lo serializa como {error:{...}}. */
export class AppError extends HttpException {
  constructor(
    readonly code: ErrorCode,
    message: string,
    status: number,
    readonly details?: unknown,
  ) {
    super({ code, message, details }, status);
  }
}

export const unauthenticated = (message = 'Debes iniciar sesión para continuar') =>
  new AppError(ErrorCode.UNAUTHENTICATED, message, 401);
export const forbidden = (message = 'No tienes permiso para realizar esta acción') =>
  new AppError(ErrorCode.FORBIDDEN, message, 403);
export const notFound = (message = 'Recurso no encontrado') =>
  new AppError(ErrorCode.NOT_FOUND, message, 404);
export const conflict = (
  message: string,
  code: ErrorCode = ErrorCode.CONFLICT,
  details?: unknown,
) => new AppError(code, message, 409, details);
export const validationFailed = (message: string, details?: unknown) =>
  new AppError(ErrorCode.VALIDATION_FAILED, message, 400, details);
