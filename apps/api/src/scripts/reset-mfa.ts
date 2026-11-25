/* oxlint-disable no-console -- script de línea de comandos: la salida estándar es su interfaz. */
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { apiEnvSchema, parseEnv } from '@marketplace/core';
import { AppModule } from '../app.module.js';
import { MfaService } from '../modules/identity/mfa.service.js';

/**
 * Restablece la verificación en dos pasos de una cuenta del personal que perdió su dispositivo y sus códigos de
 * recuperación. Cierra todas sus sesiones y deja un registro de auditoría sin actor (lo ejecuta infraestructura).
 * La persona volverá a configurar MFA en su próximo ingreso.
 *
 *   node dist/scripts/reset-mfa.js admin@empresa.pe
 */
const email = process.argv[2];
if (!email) {
  console.error('Uso: reset-mfa <correo del administrador>');
  process.exit(1);
}

const config = parseEnv(apiEnvSchema);
const app = await NestFactory.createApplicationContext(AppModule.forRoot(config), {
  logger: false,
});
const done = await app.get(MfaService).resetForOperator(email);
console.log(done ? `MFA restablecido para ${email}.` : `No existe una cuenta con ese correo.`);
await app.close();
process.exit(done ? 0 : 2);
