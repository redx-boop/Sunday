import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles } from '../common/decorators';
import type { AuthenticatedUser } from '../common/domain';
import {
  CreateAlbumDto,
  QueryGalleryPhotosDto,
  UpdateAlbumDto,
  UpdateCaptionDto,
} from './dto/gallery.dto';
import { GalleryService, type GalleryAlbumView, type GalleryPhotoView, type GalleryUploaderFilter } from './gallery.service';

@ApiTags('Gallery')
@ApiBearerAuth('bearer')
@Controller('gallery')
export class GalleryController {
  constructor(private readonly gallery: GalleryService) {}

  @Get('photos')
  @ApiOperation({ summary: 'Browse trip photographs from published entries. Filters: uploader, date range, album.' })
  photos(
    @Query() query: QueryGalleryPhotosDto,
  ): Promise<{ items: GalleryPhotoView[]; nextCursor: string | null }> {
    return this.gallery.listPhotos(query);
  }

  @Get('uploaders')
  @ApiOperation({ summary: 'List members who have uploaded photos, for the gallery filter' })
  uploaders(): Promise<{ uploaders: GalleryUploaderFilter[] }> {
    return this.gallery.listUploaders();
  }

  @Get('albums')
  @ApiOperation({ summary: 'List family photo albums with counts and cover photos' })
  albums(): Promise<{ albums: GalleryAlbumView[] }> {
    return this.gallery.listAlbums();
  }

  @Post('albums')
  @Roles('ADMIN', 'TRAVELER')
  @ApiOperation({ summary: 'Create a photo album' })
  createAlbum(@Body() dto: CreateAlbumDto, @CurrentUser() actor: AuthenticatedUser): Promise<GalleryAlbumView> {
    return this.gallery.createAlbum(actor, dto);
  }

  @Patch('albums/:id')
  @Roles('ADMIN', 'TRAVELER')
  @ApiOperation({ summary: 'Rename or describe an album. Only its creator or an administrator can change it.' })
  updateAlbum(
    @Param('id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) id: string,
    @Body() dto: UpdateAlbumDto,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<GalleryAlbumView> {
    return this.gallery.updateAlbum(actor, id, dto);
  }

  @Delete('albums/:id')
  @Roles('ADMIN', 'TRAVELER')
  @HttpCode(204)
  @ApiOperation({ summary: 'Delete an album. Its photos stay in the journal.' })
  async deleteAlbum(
    @Param('id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) id: string,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<void> {
    await this.gallery.deleteAlbum(actor, id);
  }

  @Put('albums/:id/photos/:imageId')
  @Roles('ADMIN', 'TRAVELER')
  @HttpCode(204)
  @ApiOperation({ summary: 'Add a trip photo to an album you manage' })
  async addPhoto(
    @Param('id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) id: string,
    @Param('imageId', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) imageId: string,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<void> {
    await this.gallery.addPhoto(actor, id, imageId);
  }

  @Delete('albums/:id/photos/:imageId')
  @Roles('ADMIN', 'TRAVELER')
  @HttpCode(204)
  @ApiOperation({ summary: 'Remove a trip photo from an album you manage' })
  async removePhoto(
    @Param('id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) id: string,
    @Param('imageId', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) imageId: string,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<void> {
    await this.gallery.removePhoto(actor, id, imageId);
  }

  @Patch('photos/:imageId')
  @Roles('ADMIN', 'TRAVELER')
  @ApiOperation({ summary: 'Add, change or clear a caption on a trip photo' })
  updateCaption(
    @Param('imageId', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) imageId: string,
    @Body() dto: UpdateCaptionDto,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<{ id: string; caption: string | null }> {
    return this.gallery.updateCaption(actor, imageId, dto);
  }
}
