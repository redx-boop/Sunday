import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsString, Length } from 'class-validator';

export class LoginDto {
  @ApiProperty({ example: 'maya' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsString()
  @Length(1, 30, { message: 'Enter your username.' })
  username: string;

  @ApiProperty({ example: '482913', description: 'Your 4–12 digit PIN' })
  @IsString()
  @Length(1, 64, { message: 'Enter your PIN.' })
  pin: string;
}
