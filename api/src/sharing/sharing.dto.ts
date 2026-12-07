import { Transform } from 'class-transformer';
import { IsString, IsUUID, MaxLength, MinLength } from 'class-validator';
import { CreatePinDto } from '../review/review.dto';
export class ClientIdentityDto {
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString() @MinLength(1) @MaxLength(100)
  clientName!: string;
}
export class ClientPinDto extends CreatePinDto {
  @IsUUID() versionId!: string;
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString() @MinLength(1) @MaxLength(100)
  clientName!: string;
}
export class ClientCommentDto extends ClientIdentityDto {
  @IsUUID() pinId!: string;
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString() @MinLength(1) @MaxLength(5000)
  body!: string;
}
export class ClientApproveDto extends ClientIdentityDto {
  @IsUUID() versionId!: string;
}
