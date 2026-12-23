import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsString, Length, Matches } from 'class-validator';
import { ROLES, type Role } from '../../common/domain';

export const USERNAME_PATTERN = /^[a-z0-9][a-z0-9._-]{2,23}$/;
export const PIN_PATTERN = /^\d{4,12}$/;

export class CreateUserDto {
  @ApiProperty({ example: 'Maya Sunday', minLength: 2, maxLength: 80 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value))
  @IsString()
  @Length(2, 80, { message: 'Full name must be 2 to 80 characters.' })
  fullName: string;

  @ApiProperty({ example: 'maya', description: 'Lowercase letters, numbers, dots, dashes and underscores. 3–24 characters.' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsString()
  @Matches(USERNAME_PATTERN, {
    message: 'Username must be 3–24 characters. Use lowercase letters, numbers, dots, dashes or underscores.',
  })
  username: string;

  @ApiProperty({ example: 'Daughter', minLength: 2, maxLength: 60 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value))
  @IsString()
  @Length(2, 60, { message: 'Relationship must be 2 to 60 characters.' })
  relationship: string;

  @ApiProperty({ enum: ROLES, example: 'TRAVELER' })
  @IsIn(ROLES, { message: 'Role must be ADMIN, TRAVELER or FAMILY_VIEWER.' })
  role: Role;

  @ApiProperty({ example: '482913', description: '4–12 digits. Stored only as an Argon2id hash.' })
  @IsString()
  @Matches(PIN_PATTERN, { message: 'PIN must be 4 to 12 digits.' })
  pin: string;
}
