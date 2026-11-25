import { Injectable, type PipeTransform } from '@nestjs/common';
import { z } from '@marketplace/validators';
import { validationFailed } from './app-error.js';

/** Valida y transforma la entrada con Zod; descarta claves desconocidas (merchantId, role, status...). */
@Injectable()
export class ZodPipe<S extends z.ZodType> implements PipeTransform<unknown, z.output<S>> {
  constructor(private readonly schema: S) {}

  transform(value: unknown): z.output<S> {
    const result = this.schema.safeParse(value ?? {});
    if (!result.success) {
      const fields: Record<string, string[]> = {};
      for (const issue of result.error.issues) {
        const key = issue.path.join('.') || '_';
        (fields[key] ??= []).push(issue.message);
      }
      throw validationFailed('Los datos enviados no son válidos', { fields });
    }
    return result.data;
  }
}

/** Esquema JSON (entrada) para documentar el cuerpo en OpenAPI. */
export function toOpenApiSchema(schema: z.ZodType): Record<string, unknown> {
  return z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' }) as Record<string, unknown>;
}
