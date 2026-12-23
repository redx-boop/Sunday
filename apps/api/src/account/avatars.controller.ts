import { Controller, Get, NotFoundException, Param, ParseUUIDPipe, Query, Res } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import fs from 'node:fs';
import { Public } from '../common/decorators';
import { StorageService } from '../uploads/storage.service';
import { UsersService } from '../users/users.service';

@ApiTags('Account')
@Controller('avatars')
export class AvatarsController {
  constructor(
    private readonly users: UsersService,
    private readonly storage: StorageService,
  ) {}

  @Public()
  @Get('local/:id')
  @ApiOperation({ summary: 'Local development storage: serve a profile photograph through an expiring signed URL' })
  async localAvatar(
    @Param('id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) avatarId: string,
    @Query('expires') expires: string | undefined,
    @Query('signature') signature: string | undefined,
    @Res() res: Response,
  ): Promise<void> {
    if (!this.storage.isLocalDriver()) throw new NotFoundException('Photo not found.');
    if (!this.storage.verifyLocalSignature(avatarId, expires, signature)) {
      throw new NotFoundException('This photo link is invalid or has expired.');
    }

    const avatar = await this.users.findAvatarById(avatarId);
    if (!avatar) throw new NotFoundException('Photo not found.');

    const filePath = this.storage.resolveLocalPath(avatar.storage_path);
    if (!fs.existsSync(filePath)) throw new NotFoundException('Photo not found.');

    res.setHeader('Content-Type', avatar.mime_type);
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    fs.createReadStream(filePath).pipe(res);
  }
}
