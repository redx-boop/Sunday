import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export const MAX_POLL_OPTIONS = 10;
export const MIN_POLL_OPTIONS = 2;

export class CreatePollDto {
  @ApiProperty({ example: 'Where should we eat on the last night?', minLength: 3, maxLength: 200 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value))
  @IsString()
  @Length(3, 200, { message: 'Question must be 3 to 200 characters.' })
  question: string;

  @ApiPropertyOptional({ example: 'Pick one place. We will book a table on Friday.', maxLength: 500 })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'Description must be text.' })
  @MaxLength(500, { message: 'Description can be at most 500 characters.' })
  description?: string;

  @ApiProperty({ type: [String], example: ['Harbour grill', 'Pasta place', 'Picnic on the beach'], minItems: 2, maxItems: 10 })
  @Transform(({ value }) => (Array.isArray(value) ? value.map((item) => (typeof item === 'string' ? item.trim() : item)) : value))
  @IsArray({ message: 'Add between 2 and 10 answer options.' })
  @ArrayMinSize(MIN_POLL_OPTIONS, { message: 'Add at least two options.' })
  @ArrayMaxSize(MAX_POLL_OPTIONS, { message: 'A poll can have at most 10 options.' })
  @IsString({ each: true, message: 'Each option must be text.' })
  @Length(1, 120, { each: true, message: 'Each option must be 1 to 120 characters.' })
  options: string[];

  @ApiPropertyOptional({ description: 'ISO 8601 instant when voting closes. Must be in the future.', example: '2027-01-05T18:00:00.000Z' })
  @IsOptional()
  @IsISO8601({}, { message: 'expiresAt must be a valid ISO 8601 timestamp.' })
  expiresAt?: string;
}

export class UpdatePollDto {
  @ApiPropertyOptional({ example: 'Where should we eat on the last night?', minLength: 3, maxLength: 200 })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value))
  @IsString()
  @Length(3, 200, { message: 'Question must be 3 to 200 characters.' })
  question?: string;

  @ApiPropertyOptional({ example: 'Pick one place.', maxLength: 500 })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'Description must be text.' })
  @MaxLength(500, { message: 'Description can be at most 500 characters.' })
  description?: string;

  @ApiPropertyOptional({ description: 'ISO 8601 instant when voting closes. Send null to keep the poll open.', nullable: true })
  @IsOptional()
  @IsISO8601({}, { message: 'expiresAt must be a valid ISO 8601 timestamp.' })
  expiresAt?: string | null;
}

export class VoteDto {
  @ApiProperty({ description: 'ID of one of the options in this poll' })
  @IsUUID('all', { message: 'Choose a valid option.' })
  optionId: string;
}

export class QueryPollsDto {
  @ApiPropertyOptional({ minimum: 1, maximum: 20, default: 10 })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'limit must be a whole number.' })
  @Min(1, { message: 'limit must be at least 1.' })
  @Max(20, { message: 'limit can be at most 20.' })
  limit?: number;

  @ApiPropertyOptional({ description: 'Opaque cursor from the previous page (nextCursor)' })
  @IsOptional()
  @IsString()
  @MaxLength(400)
  cursor?: string;
}
