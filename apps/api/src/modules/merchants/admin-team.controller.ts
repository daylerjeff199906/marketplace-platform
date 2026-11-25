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
import { PlatformPermission, type TeamInvitationDto } from '@marketplace/contracts';
import { inviteMemberSchema, z } from '@marketplace/validators';
import { CurrentAuth, Meta, PlatformPermissions } from '../access/access.decorators.js';
import type { AuthContext, RequestMeta } from '../../shared/http/request-context.js';
import { RateLimit } from '../../shared/security/rate-limit.js';
import { ZodPipe } from '../../shared/http/zod.pipe.js';
import { TeamService } from './team.service.js';

const uuid = new ParseUUIDPipe();
const P = PlatformPermission;

/** Equipo de un comercio desde el backoffice (soporte cuando el propietario no puede hacerlo). Todo queda auditado. */
@ApiTags('admin-team')
@Controller('admin/merchants/:merchantId/team')
export class AdminTeamController {
  constructor(private readonly team: TeamService) {}

  @PlatformPermissions(P.MERCHANTS_READ_SENSITIVE)
  @Get()
  list(@Param('merchantId', uuid) merchantId: string) {
    return this.team.list({ merchantId });
  }

  @PlatformPermissions(P.MERCHANTS_REVIEW)
  @RateLimit({ name: 'team-invite', limit: 20, windowSec: 3600 })
  @Post('invitations')
  invite(
    @CurrentAuth() auth: AuthContext,
    @Param('merchantId', uuid) merchantId: string,
    @Body(new ZodPipe(inviteMemberSchema)) body: z.infer<typeof inviteMemberSchema>,
    @Meta() meta: RequestMeta,
  ): Promise<TeamInvitationDto> {
    return this.team.invite(auth, { merchantId }, body, meta);
  }

  @PlatformPermissions(P.MERCHANTS_REVIEW)
  @Delete('invitations/:id')
  @HttpCode(204)
  async revokeInvitation(
    @CurrentAuth() auth: AuthContext,
    @Param('merchantId', uuid) merchantId: string,
    @Param('id', uuid) id: string,
    @Meta() meta: RequestMeta,
  ): Promise<void> {
    await this.team.revokeInvitation(auth, { merchantId }, id, meta);
  }

  @PlatformPermissions(P.MERCHANTS_REVIEW)
  @Delete(':userId')
  @HttpCode(204)
  async remove(
    @CurrentAuth() auth: AuthContext,
    @Param('merchantId', uuid) merchantId: string,
    @Param('userId', uuid) userId: string,
    @Meta() meta: RequestMeta,
  ): Promise<void> {
    await this.team.remove(auth, { merchantId }, userId, meta);
  }
}
