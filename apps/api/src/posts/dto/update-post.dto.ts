import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Length,
} from 'class-validator';
import { CATEGORIES, MAX_POST_IMAGES, type Category } from '../../common/domain';

export class UpdatePostDto {
  @ApiPropertyOptional({ example: 'First morning by the harbour', minLength: 2, maxLength: 120 })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value))
  @IsString()
  @Length(2, 120, { message: 'Title must be 2 to 120 characters.' })
  title?: string;

  @ApiPropertyOptional({ example: 'Updated story text...', minLength: 1, maxLength: 5000 })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(1, 5000, { message: 'Story must be 1 to 5000 characters.' })
  content?: string;

  @ApiPropertyOptional({ enum: CATEGORIES, example: 'travel' })
  @IsOptional()
  @IsIn(CATEGORIES, { message: 'Choose a valid subject.' })
  category?: Category;

  @ApiPropertyOptional({
    type: [String],
    description:
      'Complete, ordered list of photo IDs for the entry. Include existing photo IDs to keep them and pending upload IDs to add them. Omit to leave photos unchanged.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_POST_IMAGES, { message: `An entry can have up to ${MAX_POST_IMAGES} photos.` })
  @ArrayUnique({ message: 'Each photo can only be used once.' })
  @IsUUID('all', { each: true, message: 'One or more photo IDs are invalid.' })
  imageIds?: string[];
}
