import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsISO8601, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';
import { CATEGORIES, MAX_PAGE_SIZE, type Category } from '../../common/domain';

export class QueryPostsDto {
  @ApiPropertyOptional({ enum: CATEGORIES })
  @IsOptional()
  @IsIn(CATEGORIES, { message: 'Choose a valid subject.' })
  category?: Category;

  @ApiPropertyOptional({ description: 'Filter by author account ID' })
  @IsOptional()
  @IsUUID('all', { message: 'authorId must be a valid ID.' })
  authorId?: string;

  @ApiPropertyOptional({ description: 'Only entries created at or after this ISO 8601 instant', example: '2026-12-01T00:00:00.000Z' })
  @IsOptional()
  @IsISO8601({}, { message: 'from must be an ISO 8601 date or timestamp.' })
  from?: string;

  @ApiPropertyOptional({ description: 'Only entries created at or before this ISO 8601 instant', example: '2026-12-31T23:59:59.999Z' })
  @IsOptional()
  @IsISO8601({}, { message: 'to must be an ISO 8601 date or timestamp.' })
  to?: string;

  @ApiPropertyOptional({ minimum: 1, maximum: MAX_PAGE_SIZE, default: 8 })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'limit must be a whole number.' })
  @Min(1, { message: 'limit must be at least 1.' })
  @Max(MAX_PAGE_SIZE, { message: `limit can be at most ${MAX_PAGE_SIZE}.` })
  limit?: number;

  @ApiPropertyOptional({ description: 'Opaque cursor from the previous page (nextCursor)' })
  @IsOptional()
  @IsString()
  @MaxLength(400)
  cursor?: string;
}
