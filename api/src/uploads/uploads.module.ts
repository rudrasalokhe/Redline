import { Body, Controller, Module, NotFoundException, Post, Req, UseGuards } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { AuthModule } from '../auth/auth.module';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PrismaService } from '../prisma.service';
import { StorageModule } from './storage.module';
import { StorageService } from './storage.service';
import { UploadUrlDto } from './upload.dto';
import { projectAccess, requireProject } from '../projects/access';
@Controller('versions')
@UseGuards(JwtAuthGuard)
class UploadsController {
  constructor(private readonly prisma: PrismaService, private readonly storage: StorageService) {}
  @Post('upload-url') async upload(@Req() req: { user: { id: string } }, @Body() dto: UploadUrlDto) {
    const asset = await this.prisma.asset.findFirst({ where: { id: dto.assetId, project: projectAccess(req.user.id) } });
    if (!asset) throw new NotFoundException('Asset not found');
    await requireProject(this.prisma, asset.projectId, req.user.id, 'write');
    const fileKey = `uploads/${req.user.id}/${dto.assetId}/${randomUUID()}`;
    const uploadUrl = await this.storage.signUpload(fileKey, dto.contentType, dto.sizeBytes);
    await this.prisma.uploadIntent.create({ data: { fileKey, assetId: dto.assetId, ownerId: req.user.id, originalName: dto.fileName, contentType: dto.contentType, sizeBytes: dto.sizeBytes, expiresAt: new Date(Date.now() + 15 * 60_000) } });
    return { uploadUrl, fileKey, expiresIn: 300, headers: { 'Content-Type': dto.contentType } };
  }
}
@Module({ imports: [AuthModule, StorageModule], controllers: [UploadsController] })
export class UploadsModule {}
