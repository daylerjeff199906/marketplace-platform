import { Module } from '@nestjs/common';
import { SecretBox } from '@marketplace/core';
import { APP_CONFIG, type AppConfig } from '../../config/app-config.js';
import { RateLimitService } from '../../shared/security/rate-limit.js';
import { AccountController } from './account.controller.js';
import { AccountService } from './account.service.js';
import { AccountSetupService } from './account-setup.service.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { MfaController } from './mfa.controller.js';
import { MfaService } from './mfa.service.js';
import { PasswordService } from './password.service.js';
import { SessionService } from './session.service.js';
import { FakeOidcProvider } from './oidc/fake-oidc.provider.js';
import { GoogleOidcProvider } from './oidc/google-oidc.provider.js';
import { OidcController } from './oidc/oidc.controller.js';
import { OidcService } from './oidc/oidc.service.js';
import { OIDC_PROVIDER, type OidcProvider } from './oidc/oidc.types.js';

@Module({
  controllers: [AuthController, AccountController, OidcController, MfaController],
  providers: [
    AuthService,
    AccountService,
    AccountSetupService,
    MfaService,
    PasswordService,
    SessionService,
    OidcService,
    {
      provide: OIDC_PROVIDER,
      inject: [APP_CONFIG, SecretBox],
      useFactory: (config: AppConfig, box: SecretBox): OidcProvider | null => {
        if (config.OIDC_PROVIDER === 'fake') return new FakeOidcProvider(box);
        if (config.OIDC_PROVIDER === 'google')
          return new GoogleOidcProvider(
            config.GOOGLE_CLIENT_ID ?? '',
            config.GOOGLE_CLIENT_SECRET ?? '',
          );
        return null;
      },
    },
    RateLimitService,
    {
      provide: SecretBox,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => new SecretBox(config.TOKEN_ENCRYPTION_KEY),
    },
  ],
  exports: [SessionService, RateLimitService, MfaService],
})
export class IdentityModule {}
