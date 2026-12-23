import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsInt, IsISO8601, IsOptional, IsString, Length, Max, MaxLength, Min } from 'class-validator';

export class CreateTimelineEventDto {
  @ApiProperty({ example: 'Sunrise at the harbour', minLength: 2, maxLength: 120 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value))
  @IsString()
  @Length(2, 120, { message: 'Title must be 2 to 120 characters.' })
  title: string;

  @ApiProperty({ example: 'We walked down to the pier with warm pastries and watched the boats return.', minLength: 1, maxLength: 2000 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(1, 2000, { message: 'Description must be 1 to 2000 characters.' })
  description: string;

  @ApiProperty({ example: 'Old Harbour, Cascais', minLength: 1, maxLength: 120 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value))
  @IsString()
  @Length(1, 120, { message: 'Location must be 1 to 120 characters.' })
  location: string;

  @ApiProperty({ example: '2026-12-20T07:30:00.000Z', description: 'When the activity happens (ISO 8601)' })
  @IsISO8601({}, { message: 'startsAt must be a valid ISO 8601 timestamp.' })
  startsAt: string;
}

export class UpdateTimelineEventDto {
  @ApiPropertyOptional({ example: 'Sunrise at the harbour', minLength: 2, maxLength: 120 })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value))
  @IsString()
  @Length(2, 120, { message: 'Title must be 2 to 120 characters.' })
  title?: string;

  @ApiPropertyOptional({ example: 'We walked down to the pier.', minLength: 1, maxLength: 2000 })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(1, 2000, { message: 'Description must be 1 to 2000 characters.' })
  description?: string;

  @ApiPropertyOptional({ example: 'Old Harbour, Cascais', minLength: 1, maxLength: 120 })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value))
  @IsString()
  @Length(1, 120, { message: 'Location must be 1 to 120 characters.' })
  location?: string;

  @ApiPropertyOptional({ example: '2026-12-20T07:30:00.000Z' })
  @IsOptional()
  @IsISO8601({}, { message: 'startsAt must be a valid ISO 8601 timestamp.' })
  startsAt?: string;
}

export class QueryTimelineDto {
  @ApiPropertyOptional({ description: 'Only activities at or after this ISO 8601 instant' })
  @IsOptional()
  @IsISO8601({}, { message: 'from must be an ISO 8601 date or timestamp.' })
  from?: string;

  @ApiPropertyOptional({ description: 'Only activities at or before this ISO 8601 instant' })
  @IsOptional()
  @IsISO8601({}, { message: 'to must be an ISO 8601 date or timestamp.' })
  to?: string;

  @ApiPropertyOptional({ minimum: 1, maximum: 50, default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'limit must be a whole number.' })
  @Min(1, { message: 'limit must be at least 1.' })
  @Max(50, { message: 'limit can be at most 50.' })
  limit?: number;

  @ApiPropertyOptional({ description: 'Opaque cursor from the previous page (nextCursor)' })
  @IsOptional()
  @IsString()
  @MaxLength(400)
  cursor?: string;
}
