import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsInt, IsISO8601, IsOptional, IsString, IsUUID, Length, Max, MaxLength, Min } from 'class-validator';

export class QueryGalleryPhotosDto {
  @ApiPropertyOptional({ description: 'Filter by the member who uploaded the photo' })
  @IsOptional()
  @IsUUID('all', { message: 'uploaderId must be a valid ID.' })
  uploaderId?: string;

  @ApiPropertyOptional({ description: 'Only photos in this album' })
  @IsOptional()
  @IsUUID('all', { message: 'albumId must be a valid album ID.' })
  albumId?: string;

  @ApiPropertyOptional({ description: 'Only photos uploaded at or after this ISO 8601 instant' })
  @IsOptional()
  @IsISO8601({}, { message: 'from must be an ISO 8601 date or timestamp.' })
  from?: string;

  @ApiPropertyOptional({ description: 'Only photos uploaded at or before this ISO 8601 instant' })
  @IsOptional()
  @IsISO8601({}, { message: 'to must be an ISO 8601 date or timestamp.' })
  to?: string;

  @ApiPropertyOptional({ minimum: 1, maximum: 24, default: 12 })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'limit must be a whole number.' })
  @Min(1, { message: 'limit must be at least 1.' })
  @Max(24, { message: 'limit can be at most 24.' })
  limit?: number;

  @ApiPropertyOptional({ description: 'Opaque cursor from the previous page (nextCursor)' })
  @IsOptional()
  @IsString()
  @MaxLength(400)
  cursor?: string;
}

export class CreateAlbumDto {
  @ApiProperty({ example: 'Beach days', minLength: 1, maxLength: 80 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'Enter an album name.' })
  @Length(1, 80, { message: 'Album name must be 1 to 80 characters.' })
  name: string;

  @ApiPropertyOptional({ example: 'Salt, sand and the blue umbrella.', maxLength: 300 })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'Description must be text.' })
  @MaxLength(300, { message: 'Description can be at most 300 characters.' })
  description?: string;
}

export class UpdateAlbumDto {
  @ApiPropertyOptional({ example: 'Beach days', minLength: 1, maxLength: 80 })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'Enter an album name.' })
  @Length(1, 80, { message: 'Album name must be 1 to 80 characters.' })
  name?: string;

  @ApiPropertyOptional({ example: 'Salt, sand and the blue umbrella.', maxLength: 300 })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'Description must be text.' })
  @MaxLength(300, { message: 'Description can be at most 300 characters.' })
  description?: string;
}

export class UpdateCaptionDto {
  @ApiProperty({ example: 'The blue umbrella, day three.', maxLength: 300, description: 'Send an empty string to clear the caption.' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'Caption must be text.' })
  @MaxLength(300, { message: 'Caption can be at most 300 characters.' })
  caption: string;
}
