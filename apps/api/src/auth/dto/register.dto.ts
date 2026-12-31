import { IsEmail, IsOptional, IsString, MaxLength } from 'class-validator';

import { SenhaDaConta } from './senha-da-conta';

export class RegisterDto {
  @IsEmail()
  email: string;

  @SenhaDaConta()
  password: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  name?: string;
}
