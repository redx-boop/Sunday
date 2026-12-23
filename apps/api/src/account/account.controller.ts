import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Patch,
  Post,
  Put,
  Req,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { AuthService } from '../auth/auth.service';
import { setRefreshCookie } from '../auth/refresh-cookie';
import { CurrentUser, Roles } from '../common/decorators';
import { MAX_IMAGE_BYTES, type AuthenticatedUser } from '../common/domain';
import { UsersService, type AccountView } from '../users/users.service';
import { ChangePinDto } from './dto/change-pin.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';

@ApiTags('Account')
@ApiBearerAuth('bearer')
@Roles('ADMIN')
@Controller('account')
export class AccountController {
  constructor(
    private readonly users: UsersService,
    private readonly auth: AuthService,
    private readonly config: ConfigService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Own account details, including status, role and creation date' })
  getOwn(@CurrentUser() user: AuthenticatedUser): Promise<AccountView> {
    return this.users.getOwnAccount(user.id);
  }

  @Patch()
  @ApiOperation({
    summary: 'Update own display name, username and relationship. Role and active state cannot be changed here.',
  })
  updateOwn(
    @Body() dto: UpdateProfileDto,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<AccountView> {
    return this.users.updateOwnProfile(actor.id, dto, actor);
  }

  @Put('pin')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Change own PIN after confirming the current one. Other sessions are signed out; this device stays signed in.',
  })
  async changeOwnPin(
    @Body() dto: ChangePinDto,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ accessToken: string; user: AuthenticatedUser }> {
    const result = await this.auth.changeOwnPin(actor.id, dto, actor, req.headers['user-agent']);
    setRefreshCookie(res, this.config, result.refreshToken, this.auth.getRefreshTtlMs());
    return { accessToken: result.accessToken, user: result.user };
  }

  @Post('avatar')
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: { file: { type: 'string', format: 'binary' } },
      required: ['file'],
    },
  })
  @ApiOperation({ summary: 'Upload own profile photograph (JPEG, PNG or WebP, max 8 MB)' })
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_IMAGE_BYTES, files: 1 } }))
  uploadOwnAvatar(
    @CurrentUser() actor: AuthenticatedUser,
    @UploadedFile() file: Express.Multer.File | undefined,
  ): Promise<AccountView> {
    return this.users.uploadOwnAvatar(actor.id, file, actor);
  }

  @Delete('avatar')
  @HttpCode(200)
  @ApiOperation({ summary: 'Remove own profile photograph' })
  removeOwnAvatar(@CurrentUser() actor: AuthenticatedUser): Promise<AccountView> {
    return this.users.removeOwnAvatar(actor.id, actor);
  }
}
