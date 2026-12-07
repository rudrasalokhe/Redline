import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import { CommentDto, CreatePinDto, CreateVersionDto } from './review.dto';
import { StorageService } from '../uploads/storage.service';
import { ImageJobs } from '../uploads/jobs.service';
import { projectAccess, requireProject } from '../projects/access';
const versionSelect = { id: true, assetId: true, number: true, status: true, approvedByName: true, approvedAt: true, lockedAt: true, thumbnailKey: true, storageKey: true, imageUrl: true, width: true, height: true, format: true, processingError: true, createdAt: true } satisfies Prisma.VersionSelect;
const comments = { orderBy: [{ createdAt: 'asc' as const }, { id: 'asc' as const }], include: { author: { select: { id: true, name: true } } } };
@Injectable()
export class ReviewService {
  private readonly logger = new Logger(ReviewService.name);
  constructor(private readonly prisma: PrismaService, private readonly storage: StorageService, private readonly jobs: ImageJobs) {}
  private async present(version: Prisma.VersionGetPayload<{ select: typeof versionSelect }>) {
    const { thumbnailKey, storageKey, ...safe } = version;
    return { ...safe, thumbnailUrl: thumbnailKey ? await this.storage.signRead(thumbnailKey) : null };
  }
  async versions(id: string, ownerId: string) {
    const asset = await this.prisma.asset.findFirst({ where: { id, project: projectAccess(ownerId) }, select: { id: true } });
    if (!asset) throw new NotFoundException('Asset not found');
    const versions = await this.prisma.version.findMany({ where: { assetId: id }, orderBy: { number: 'desc' }, select: versionSelect });
    return Promise.all(versions.map(version => this.present(version)));
  }
  async compare(id: string, ownerId: string, a: number, b: number) {
    if (a === b) throw new BadRequestException('Choose two different versions');
    const asset = await this.prisma.asset.findFirst({ where: { id, project: projectAccess(ownerId) }, select: { id: true } });
    if (!asset) throw new NotFoundException('Asset not found');
    const rows = await this.prisma.version.findMany({ where: { assetId: id, number: { in: [a, b] } }, select: versionSelect });
    if (rows.length !== 2) throw new NotFoundException('Version not found');
    if (rows.some(row => !['READY', 'IN_REVIEW', 'APPROVED'].includes(row.status))) throw new ConflictException('Both versions must be ready to compare');
    const older = rows.reduce((x, y) => x.number < y.number ? x : y);
    const counts = await this.prisma.pin.groupBy({ by: ['resolvedAt'], where: { versionId: older.id }, _count: { _all: true } });
    const open = counts.filter(row => !row.resolvedAt).reduce((sum, row) => sum + row._count._all, 0);
    const resolved = counts.filter(row => row.resolvedAt).reduce((sum, row) => sum + row._count._all, 0);
    const images = await Promise.all([a, b].map(async number => {
      const row = rows.find(row => row.number === number)!;
      const imageUrl = row.storageKey ? await this.storage.signRead(row.storageKey) : row.imageUrl;
      if (!imageUrl) throw new ConflictException('Version image is unavailable');
      return { id: row.id, number, imageUrl, width: row.width, height: row.height };
    }));
    return { a: images[0], b: images[1], olderVersion: older.number, pinCounts: { open, resolved, total: open + resolved } };
  }
  async asset(id: string, ownerId: string) {
    const asset = await this.prisma.asset.findFirst({ where: { id, project: projectAccess(ownerId) }, select: {
      id: true, name: true, projectId: true, versions: { orderBy: { number: 'desc' }, take: 1, select: versionSelect },
    } });
    if (!asset) throw new NotFoundException('Asset not found');
    const access = await requireProject(this.prisma, asset.projectId, ownerId);
    return { ...asset, role: access.role, versions: await Promise.all(asset.versions.map(version => this.present(version))) };
  }
  async createVersion(id: string, ownerId: string, dto: CreateVersionDto) {
    const accessible = await this.prisma.asset.findFirst({ where: { id, project: projectAccess(ownerId) } });
    if (!accessible) throw new NotFoundException('Asset not found');
    await requireProject(this.prisma, accessible.projectId, ownerId, 'write');
    const intent = await this.prisma.uploadIntent.findFirst({ where: { fileKey: dto.fileKey, assetId: id, ownerId } });
    if (!intent) throw new NotFoundException('Upload not found for this asset');
    const prior = await this.prisma.version.findUnique({ where: { uploadKey: dto.fileKey }, select: versionSelect });
    if (prior) return this.present(prior);
    if (intent.expiresAt < new Date()) throw new BadRequestException('Upload expired. Select the file again.');
    let head;
    try { head = await this.storage.head(dto.fileKey); }
    catch (error) {
      if (error instanceof NotFoundException) throw new BadRequestException('Upload the file before creating a version');
      throw new ServiceUnavailableException('Could not verify the uploaded file. Please retry.');
    }
    if (head.ContentLength !== intent.sizeBytes || head.ContentType !== intent.contentType || !head.ETag) throw new BadRequestException('Uploaded file does not match the upload request');
    const created = await this.prisma.transaction(async tx => {
      const asset = await tx.asset.findFirst({ where: { id, project: projectAccess(ownerId) } });
      if (!asset) throw new NotFoundException('Asset not found');
      await requireProject(tx, asset.projectId, ownerId, 'write');
      // Serialize version allocation per asset, including concurrent requests.
      await tx.asset.updateMany({ where: { id }, data: { writeRevision: { increment: 1 } } });
      const existing = await tx.version.findUnique({ where: { uploadKey: dto.fileKey }, select: versionSelect });
      if (existing) return existing;
      const latest = await tx.version.aggregate({ where: { assetId: id }, _max: { number: true } });
      const version = await tx.version.create({ data: { assetId: id, uploadedById: ownerId, number: (latest._max.number ?? 0) + 1, status: 'PROCESSING', uploadKey: dto.fileKey, sourceETag: head.ETag, originalName: intent.originalName, sizeBytes: BigInt(intent.sizeBytes) }, select: versionSelect });
      await tx.activityLog.create({ data: { projectId: asset.projectId, actorId: ownerId, type: 'VERSION_UPLOADED', metadata: { assetId: id, versionId: version.id, number: version.number } } });
      return version;
    });
    try { await this.jobs.enqueue(created.id); }
    catch { this.logger.warn(`Version ${created.id} is persisted; the MongoDB worker will recover it.`); }
    return this.present(created);
  }
  private async version(tx: Prisma.TransactionClient, id: string, ownerId: string, writable = false) {
    if (writable) await tx.version.updateMany({ where: { id }, data: { writeRevision: { increment: 1 } } });
    const version = await tx.version.findFirst({ where: { id, asset: { project: projectAccess(ownerId) } }, include: { asset: true } });
    if (!version) throw new NotFoundException('Version not found');
    if (writable) await requireProject(tx, version.asset.projectId, ownerId, 'write');
    if (writable && (version.lockedAt || version.status === 'APPROVED')) throw new ConflictException('Version is approved and locked');
    if (writable && !['READY', 'IN_REVIEW'].includes(version.status)) throw new ConflictException('Wait until image processing is ready');
    return version;
  }
  async pins(id: string, ownerId: string) {
    await this.version(this.prisma, id, ownerId);
    return this.prisma.pin.findMany({ where: { versionId: id }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], include: { comments } });
  }
  async createPin(id: string, ownerId: string, dto: CreatePinDto) {
    return this.prisma.transaction(async tx => {
      const version = await this.version(tx, id, ownerId, true);
      const pin = await tx.pin.create({ data: { versionId: id, authorId: ownerId, x: dto.x, y: dto.y,
        comments: { create: { authorId: ownerId, body: dto.body } } }, include: { comments } });
      await tx.activityLog.create({ data: { projectId: version.asset.projectId, actorId: ownerId, type: 'PIN_CREATED', metadata: { versionId: id, pinId: pin.id, commentId: pin.comments[0].id } } });
      return pin;
    });
  }
  private async pin(tx: Prisma.TransactionClient, id: string, ownerId: string) {
    const pin = await tx.pin.findFirst({ where: { id, version: { asset: { project: projectAccess(ownerId) } } }, include: { version: { include: { asset: true } } } });
    if (!pin) throw new NotFoundException('Pin not found');
    await this.version(tx, pin.versionId, ownerId, true);
    return pin;
  }
  async comment(id: string, ownerId: string, dto: CommentDto) {
    return this.prisma.transaction(async tx => {
      const pin = await this.pin(tx, id, ownerId);
      const comment = await tx.comment.create({ data: { pinId: id, authorId: ownerId, body: dto.body }, include: { author: { select: { id: true, name: true } } } });
      await tx.activityLog.create({ data: { projectId: pin.version.asset.projectId, actorId: ownerId, type: 'COMMENT_CREATED', metadata: { pinId: id, commentId: comment.id } } });
      return comment;
    });
  }
  async resolve(id: string, ownerId: string, resolved: boolean) {
    return this.prisma.transaction(async tx => {
      const pin = await this.pin(tx, id, ownerId);
      const updated = await tx.pin.update({ where: { id }, data: { resolvedAt: resolved ? pin.resolvedAt ?? new Date() : null }, include: { comments } });
      if (!!pin.resolvedAt !== resolved) await tx.activityLog.create({ data: { projectId: pin.version.asset.projectId, actorId: ownerId, type: resolved ? 'PIN_RESOLVED' : 'PIN_REOPENED', metadata: { assetId: pin.version.assetId, versionId: pin.versionId, pinId: id } } });
      return updated;
    });
  }
}
