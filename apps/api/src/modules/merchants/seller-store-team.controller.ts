import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiTags } from '@nestjs/swagger';
import multer from 'multer';
import {
  MerchantPermission,
  type StoreSettingsDto,
  type TeamInvitationDto,
} from '@marketplace/contracts';
import {
  acceptInvitationSchema,
  changeMemberRoleSchema,
  inviteMemberSchema,
  storeSettingsSchema,
  z,
} from '@marketplace/validators';
import { CurrentAuth, CurrentMerchant, MerchantScoped, Meta } from '../access/access.decorators.js';
import type {
  AuthContext,
  MerchantContext,
  RequestMeta,
} from '../../shared/http/request-context.js';
import { RateLimit } from '../../shared/security/rate-limit.js';
import { ZodPipe } from '../../shared/http/zod.pipe.js';
import { StoreService } from './store.service.js';
import { TeamService } from './team.service.js';

const uuid = new ParseUUIDPipe();
const M = MerchantPermission;

/** Presencia pública de la tienda (logo, políticas, horario) del comercio activo. */
@ApiTags('seller-store')
@Controller('seller/store')
export class SellerStoreController {
  constructor(private readonly store: StoreService) {}

  @MerchantScoped(M.MERCHANT_READ)
  @Get()
  get(@CurrentMerchant() ctx: MerchantContext): Promise<StoreSettingsDto> {
    return this.store.get(ctx);
  }

  @MerchantScoped(M.MERCHANT_UPDATE)
  @Patch()
  update(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Body(new ZodPipe(storeSettingsSchema)) body: z.infer<typeof storeSettingsSchema>,
    @Meta() meta: RequestMeta,
  ): Promise<StoreSettingsDto> {
    return this.store.update(auth, ctx, body, meta);
  }

  @MerchantScoped(M.MERCHANT_UPDATE)
  @RateLimit({ name: 'logo-upload', limit: 30, windowSec: 3600 })
  @ApiConsumes('multipart/form-data')
  @Put('logo')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: multer.memoryStorage(),
      limits: { fileSize: 1_048_576, files: 1, fields: 0 },
    }),
  )
  setLogo(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Meta() meta: RequestMeta,
  ): Promise<StoreSettingsDto> {
    return this.store.setLogo(
      auth,
      ctx,
      file ? { buffer: file.buffer, size: file.size } : undefined,
      meta,
    );
  }

  @MerchantScoped(M.MERCHANT_UPDATE)
  @Delete('logo')
  removeLogo(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Meta() meta: RequestMeta,
  ): Promise<StoreSettingsDto> {
    return this.store.removeLogo(auth, ctx, meta);
  }
}

/** Equipo del comercio: lectura para propietario y gerente; administración solo del propietario. */
@ApiTags('seller-team')
@Controller('seller')
export class SellerTeamController {
  constructor(private readonly team: TeamService) {}

  @MerchantScoped(M.TEAM_READ)
  @Get('settings/team')
  list(@CurrentMerchant() ctx: MerchantContext) {
    return this.team.list(ctx);
  }

  @MerchantScoped(M.TEAM_MANAGE)
  @RateLimit({ name: 'team-invite', limit: 20, windowSec: 3600 })
  @Post('settings/team/invitations')
  invite(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Body(new ZodPipe(inviteMemberSchema)) body: z.infer<typeof inviteMemberSchema>,
    @Meta() meta: RequestMeta,
  ): Promise<TeamInvitationDto> {
    return this.team.invite(auth, ctx, body, meta);
  }

  @MerchantScoped(M.TEAM_MANAGE)
  @Delete('settings/team/invitations/:id')
  @HttpCode(204)
  async revokeInvitation(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Param('id', uuid) id: string,
    @Meta() meta: RequestMeta,
  ): Promise<void> {
    await this.team.revokeInvitation(auth, ctx, id, meta);
  }

  @MerchantScoped(M.TEAM_MANAGE)
  @Patch('settings/team/:userId')
  @HttpCode(204)
  async changeRole(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Param('userId', uuid) userId: string,
    @Body(new ZodPipe(changeMemberRoleSchema)) body: z.infer<typeof changeMemberRoleSchema>,
    @Meta() meta: RequestMeta,
  ): Promise<void> {
    await this.team.changeRole(auth, ctx, userId, body.role, meta);
  }

  @MerchantScoped(M.TEAM_MANAGE)
  @Delete('settings/team/:userId')
  @HttpCode(204)
  async remove(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Param('userId', uuid) userId: string,
    @Meta() meta: RequestMeta,
  ): Promise<void> {
    await this.team.remove(auth, ctx, userId, meta);
  }

  /** La persona invitada acepta con su propia sesión (sin comercio activo todavía). */
  @RateLimit({ name: 'team-accept', limit: 20, windowSec: 3600 })
  @Post('invitations/accept')
  @HttpCode(200)
  accept(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(acceptInvitationSchema)) body: z.infer<typeof acceptInvitationSchema>,
    @Meta() meta: RequestMeta,
  ) {
    return this.team.accept(auth, body.token, meta);
  }
}
