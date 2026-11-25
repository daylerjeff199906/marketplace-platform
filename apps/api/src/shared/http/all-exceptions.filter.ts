import {
  Catch,
  HttpException,
  Inject,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import type { Response } from 'express';
import { ErrorCode, type ApiErrorBody } from '@marketplace/contracts';
import type { Logger } from '@marketplace/core';
import { LOGGER } from '../../config/app-config.js';
import { AppError } from './app-error.js';
import type { AppRequest } from './request-context.js';

const STATUS_CODE_MAP: Record<number, ErrorCode> = {
  400: ErrorCode.VALIDATION_FAILED,
  401: ErrorCode.UNAUTHENTICATED,
  403: ErrorCode.FORBIDDEN,
  404: ErrorCode.NOT_FOUND,
  409: ErrorCode.CONFLICT,
  429: ErrorCode.RATE_LIMITED,
};

const STATUS_MESSAGES: Record<number, string> = {
  400: 'Solicitud no válida',
  401: 'Debes iniciar sesión para continuar',
  403: 'No tienes permiso para realizar esta acción',
  404: 'Recurso no encontrado',
  409: 'La operación entra en conflicto con el estado actual',
  413: 'La solicitud es demasiado grande',
  429: 'Demasiadas solicitudes. Intenta de nuevo más tarde',
};

/** Respuestas de error consistentes {error:{code,message,details?,requestId}} sin filtrar detalles internos. */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  constructor(@Inject(LOGGER) private readonly logger: Logger) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const req = http.getRequest<AppRequest>();
    const res = http.getResponse<Response>();

    let status = 500;
    let code: ErrorCode = ErrorCode.INTERNAL;
    let message = 'Ocurrió un error inesperado. Intenta de nuevo.';
    let details: unknown;

    if (exception instanceof AppError) {
      status = exception.getStatus();
      code = exception.code;
      message = exception.message;
      details = exception.details;
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      code = STATUS_CODE_MAP[status] ?? ErrorCode.INTERNAL;
      message = STATUS_MESSAGES[status] ?? 'Solicitud no válida';
    } else if (isClientHttpError(exception)) {
      // Errores de body-parser (JSON malformado, payload excesivo)
      status = exception.status;
      code = STATUS_CODE_MAP[status] ?? ErrorCode.VALIDATION_FAILED;
      message = STATUS_MESSAGES[status] ?? 'Solicitud no válida';
    }

    if (status >= 500) {
      this.logger.error(
        {
          requestId: req.requestId,
          err: exception instanceof Error ? exception.message : 'unknown',
        },
        'unhandled error',
      );
    }

    const body: ApiErrorBody = {
      error: {
        code,
        message,
        ...(details !== undefined ? { details } : {}),
        requestId: req.requestId,
      },
    };
    res.status(status).json(body);
  }
}

function isClientHttpError(e: unknown): e is { status: number } {
  return (
    typeof e === 'object' &&
    e !== null &&
    'status' in e &&
    typeof (e as { status: unknown }).status === 'number' &&
    (e as { status: number }).status >= 400 &&
    (e as { status: number }).status < 500
  );
}
