import {
  Controller,
  Delete,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import fs from 'node:fs';
import { CurrentUser, Public, Roles } from '../common/decorators';
import { MAX_IMAGE_BYTES, type AuthenticatedUser } from '../common/domain';
import { StorageService } from './storage.service';
import { UploadsService, type UploadedImageView } from './uploads.service';

@ApiTags('Uploads')
@Controller('uploads')
export class UploadsController {
  constructor(
    private readonly uploads: UploadsService,
    private readonly storage: StorageService,
  ) {}

  @Post('images')
  @Roles('ADMIN', 'TRAVELER')
  @ApiBearerAuth('bearer')
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: { file: { type: 'string', format: 'binary' } },
      required: ['file'],
    },
  })
  @ApiOperation({ summary: 'Upload one private photograph (JPEG, PNG or WebP, max 8 MB). Attach it to an entry later.' })
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_IMAGE_BYTES, files: 1 } }))
  uploadImage(
    @CurrentUser() user: AuthenticatedUser,
    @UploadedFile() file: Express.Multer.File | undefined,
  ): Promise<UploadedImageView> {
    return this.uploads.uploadImage(user, file);
  }

  @Delete('images/:id')
  @Roles('ADMIN', 'TRAVELER')
  @ApiBearerAuth('bearer')
  @HttpCode(204)
  @ApiOperation({ summary: 'Remove a pending upload that has not been attached to an entry' })
  async deletePendingImage(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) imageId: string,
  ): Promise<void> {
    await this.uploads.deletePendingImage(user, imageId);
  }

  @Public()
  @Get('local/:id')
  @ApiOperation({ summary: 'Local development storage: serve a photo through an expiring signed URL' })
  async localImage(
    @Param('id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) imageId: string,
    @Query('expires') expires: string | undefined,
    @Query('signature') signature: string | undefined,
    @Res() res: Response,
  ): Promise<void> {
    if (!this.storage.isLocalDriver()) throw new NotFoundException('Photo not found.');
    if (!this.storage.verifyLocalSignature(imageId, expires, signature)) {
      throw new NotFoundException('This photo link is invalid or has expired.');
    }

    const image = await this.uploads.findImage(imageId);
    if (!image) throw new NotFoundException('Photo not found.');

    const filePath = this.storage.resolveLocalPath(image.storage_path);
    if (!fs.existsSync(filePath)) throw new NotFoundException('Photo not found.');

    res.setHeader('Content-Type', image.mime_type);
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    fs.createReadStream(filePath).pipe(res);
  }
}
