import { IsIn, IsInt, IsString, IsUUID, Max, MaxLength, Min, MinLength } from 'class-validator';
export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/avif'];
export class UploadUrlDto {
  @IsUUID() assetId!: string;
  @IsString() @MinLength(1) @MaxLength(255) fileName!: string;
  @IsIn(IMAGE_TYPES) contentType!: string;
  @IsInt() @Min(1) @Max(MAX_UPLOAD_BYTES) sizeBytes!: number;
}
