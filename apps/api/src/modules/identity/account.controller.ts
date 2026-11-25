import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { SessionInfoDto } from '@marketplace/contracts';
import { changePasswordSchema, z } from '@marketplace/validators';
import { CurrentAuth, Meta } from '../access/access.decorators.js';
import type { AuthContext, RequestMeta } from '../../shared/http/request-context.js';
import { RateLimit } from '../../shared/security/rate-limit.js';
import { ZodPipe } from '../../shared/http/zod.pipe.js';
import { AccountService } from './account.service.js';

const uuid = new ParseUUIDPipe();

@ApiTags('account')
@Controller('account')
export class AccountController {
  constructor(private readonly account: AccountService) {}

  @RateLimit({ name: 'password-change', limit: 8, windowSec: 900 })
  @Post('password')
  @HttpCode(204)
  async changePassword(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(changePasswordSchema)) body: z.infer<typeof changePasswordSchema>,
    @Meta() meta: RequestMeta,
  ): Promise<void> {
    await this.account.changePassword(auth, body.currentPassword, body.newPassword, meta);
  }

  @Get('sessions')
  sessions(@CurrentAuth() auth: AuthContext): Promise<SessionInfoDto[]> {
    return this.account.list(auth);
  }

  @Post('sessions/revoke-others')
  @HttpCode(200)
  revokeOthers(@CurrentAuth() auth: AuthContext, @Meta() meta: RequestMeta) {
    return this.account.revokeOthers(auth, meta);
  }

  @Delete('sessions/:id')
  @HttpCode(204)
  async revoke(
    @CurrentAuth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @Meta() meta: RequestMeta,
  ): Promise<void> {
    await this.account.revoke(auth, id, meta);
  }
}
