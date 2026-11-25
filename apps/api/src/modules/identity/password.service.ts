import { Injectable } from '@nestjs/common';
import { hash, verify } from '@node-rs/argon2';

/** argon2id (parámetros por defecto de @node-rs/argon2: algoritmo Argon2id). */
@Injectable()
export class PasswordService {
  private dummyHash?: Promise<string>;

  hash(password: string): Promise<string> {
    return hash(password);
  }

  async verify(passwordHash: string, password: string): Promise<boolean> {
    try {
      return await verify(passwordHash, password);
    } catch {
      return false;
    }
  }

  /** Verifica contra un hash señuelo para igualar tiempos cuando el usuario no existe. */
  async burn(password: string): Promise<void> {
    this.dummyHash ??= hash('señuelo-para-igualar-tiempos');
    await this.verify(await this.dummyHash, password);
  }
}
