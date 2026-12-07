import { Transform } from 'class-transformer';
import { IsBoolean, IsInt, IsNumber, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
export class CompareDto {
  @Transform(({ value }) => Number(value)) @IsInt() @Min(1) @Max(2147483647)
  a!: number;
  @Transform(({ value }) => Number(value)) @IsInt() @Min(1) @Max(2147483647)
  b!: number;
}
export class CreateVersionDto {
  @IsString() @MaxLength(512) @Matches(/^uploads\/[0-9a-f-]+\/[0-9a-f-]+\/[0-9a-f-]+$/)
  fileKey!: string;
}
export class CommentDto {
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString() @MinLength(1) @MaxLength(5000)
  body!: string;
}
export class CreatePinDto extends CommentDto {
  @IsNumber({ allowNaN: false, allowInfinity: false }) @Min(0) @Max(100)
  x!: number;
  @IsNumber({ allowNaN: false, allowInfinity: false }) @Min(0) @Max(100)
  y!: number;
}
export class UpdatePinDto {
  @IsBoolean()
  resolved!: boolean;
}
