import { Transform } from 'class-transformer';
import { IsEmail, IsString, MaxLength, MinLength, Matches, IsByteLength } from 'class-validator';
export class LoginDto {
  @Transform(({ value }) => typeof value === 'string' ? value.trim().toLowerCase() : value)
  @IsEmail() @MaxLength(254)
  email!: string;

  @IsString() @MinLength(8) @IsByteLength(8, 72)
  password!: string;
}
export class RegisterDto extends LoginDto {
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString() @MinLength(1) @MaxLength(100) @Matches(/\S/)
  name!: string;
}

export class ProfileDto {
  @IsString() @MinLength(1) @MaxLength(100) @Matches(/\S/)
  name!: string;
  @IsString() @MaxLength(90000) @Matches(/^(data:image\/webp;base64,[A-Za-z0-9+/=]+)?$/)
  avatarUrl!: string;
}
