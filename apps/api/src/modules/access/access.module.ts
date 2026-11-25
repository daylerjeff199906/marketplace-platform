import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { OriginGuard } from '../../shared/security/origin.guard.js';
import { RateLimitGuard } from '../../shared/security/rate-limit.js';
import { IdentityModule } from '../identity/identity.module.js';
import { AccessGuard } from './access.guard.js';

@Module({
  imports: [IdentityModule],
  providers: [
    OriginGuard,
    RateLimitGuard,
    AccessGuard,
    { provide: APP_GUARD, useExisting: AccessGuard },
  ],
})
export class AccessModule {}
