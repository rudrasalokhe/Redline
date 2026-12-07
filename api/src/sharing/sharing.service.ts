import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { approvalEmail } from '../notifications/approval-email';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { randomBytes } from 'node:crypto';
import { PrismaService } from '../prisma.service';
import { StorageService } from '../uploads/storage.service';
import { ClientApproveDto, ClientCommentDto, ClientPinDto } from './sharing.dto';
const discussion = { orderBy: [{ createdAt: 'asc' as const }, { id: 'asc' as const }], select: { id: true, body: true, clientName: true, createdAt: true, author: { select: { name: true } } } };
const pinSelect = { id: true, versionId: true, x: true, y: true, resolvedAt: true, clientName: true, comments: discussion };
@Injectable()
export class SharingService {
  constructor(private readonly prisma: PrismaService, private readonly storage: StorageService, private readonly config: ConfigService) {}
  async share(assetId: string, ownerId: string) {
    const link = await this.prisma.transaction(async tx => {
      const asset = await tx.asset.findFirst({ where: { id: assetId, project: { ownerId } }, select: { id: true, projectId: true } });
      if (!asset) throw new NotFoundException('Asset not found');
      const link = await tx.shareLink.create({ data: { token: randomBytes(24).toString('hex'), assetId, createdById: ownerId, expiresAt: new Date(Date.now() + 7 * 86400000) } });
      await tx.activityLog.create({ data: { projectId: asset.projectId, actorId: ownerId, type: 'SHARE_CREATED', metadata: { assetId, expiresAt: link.expiresAt.toISOString() } } });
      return link;
    });
    return { token: link.token, expiresAt: link.expiresAt, url: `${this.config.getOrThrow<string>('WEB_ORIGIN')}/review/${link.token}` };
  }
  private async link(tx: Prisma.TransactionClient, token: string) {
    if (!/^[a-f0-9]{48}$/.test(token)) throw new NotFoundException('Review link is invalid or expired');
    const link = await tx.shareLink.findUnique({ where: { token }, include: { asset: { include: { project: { include: { owner: { select: { email: true } } } } } } } });
    if (!link || link.expiresAt <= new Date()) throw new NotFoundException('Review link is invalid or expired');
    return link;
  }
  async review(token: string) {
    const link = await this.link(this.prisma, token);
    const rows = await this.prisma.version.findMany({ where: { assetId: link.assetId }, orderBy: { number: 'desc' }, select: {
      id: true, number: true, status: true, approvedAt: true, approvedByName: true, lockedAt: true, imageUrl: true, thumbnailKey: true, width: true, height: true,
      pins: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: pinSelect },
    } });
    const versions = await Promise.all(rows.map(async ({ thumbnailKey, ...row }) => ({ ...row, thumbnailUrl: thumbnailKey ? await this.storage.signRead(thumbnailKey) : null })));
    return { asset: { id: link.assetId, name: link.asset.name }, expiresAt: link.expiresAt, versions };
  }
  private async version(tx: Prisma.TransactionClient, id: string, assetId: string, allowApproved = false) {
    // Every designer/client mutation takes this lock, so approval cannot race a new comment.
    await tx.version.updateMany({ where: { id, assetId }, data: { writeRevision: { increment: 1 } } });
    const version = await tx.version.findFirst({ where: { id, assetId } });
    if (!version) throw new NotFoundException('Version not found');
    if (allowApproved && version.status === 'APPROVED') return version;
    if (version.status === 'APPROVED' || version.lockedAt) throw new ConflictException('Version is approved and locked');
    if (!['READY', 'IN_REVIEW'].includes(version.status)) throw new ConflictException('Wait until image processing is ready');
    return version;
  }
  async pin(token: string, dto: ClientPinDto) {
    return this.prisma.transaction(async tx => {
      const link = await this.link(tx, token);
      await this.version(tx, dto.versionId, link.assetId);
      const pin = await tx.pin.create({ data: { versionId: dto.versionId, clientName: dto.clientName, x: dto.x, y: dto.y, comments: { create: { body: dto.body, clientName: dto.clientName } } }, select: pinSelect });
      await tx.activityLog.create({ data: { projectId: link.asset.projectId, clientName: dto.clientName, type: 'PIN_CREATED', metadata: { assetId: link.assetId, versionId: dto.versionId, pinId: pin.id, commentId: pin.comments[0].id } } });
      return pin;
    });
  }
  async comment(token: string, dto: ClientCommentDto) {
    return this.prisma.transaction(async tx => {
      const link = await this.link(tx, token);
      const pin = await tx.pin.findFirst({ where: { id: dto.pinId, version: { assetId: link.assetId } } });
      if (!pin) throw new NotFoundException('Pin not found');
      await this.version(tx, pin.versionId, link.assetId);
      const comment = await tx.comment.create({ data: { pinId: pin.id, clientName: dto.clientName, body: dto.body }, select: discussion.select });
      await tx.activityLog.create({ data: { projectId: link.asset.projectId, clientName: dto.clientName, type: 'COMMENT_CREATED', metadata: { assetId: link.assetId, versionId: pin.versionId, pinId: pin.id, commentId: comment.id } } });
      return comment;
    });
  }
  async approve(token: string, dto: ClientApproveDto) {
    const result = await this.prisma.transaction(async tx => {
      const link = await this.link(tx, token);
      const version = await this.version(tx, dto.versionId, link.assetId, true);
      if (version.status === 'APPROVED') return version;
      const now = new Date();
      const approved = await tx.version.update({ where: { id: version.id }, data: { status: 'APPROVED', approvedByName: dto.clientName, approvedAt: now, lockedAt: now } });
      await tx.activityLog.create({ data: { projectId: link.asset.projectId, clientName: dto.clientName, type: 'VERSION_APPROVED', metadata: { assetId: link.assetId, versionId: version.id, number: version.number } } });
      const url = `${this.config.getOrThrow<string>('WEB_ORIGIN')}/projects/${link.asset.projectId}/assets/${link.assetId}`;
      await tx.emailNotification.create({ data: { versionId: version.id, recipient: link.asset.project.owner.email, ...approvalEmail(link.asset.name, version.number, dto.clientName, url) } });
      return approved;
    });
    return { id: result.id, status: result.status, approvedAt: result.approvedAt, approvedByName: result.approvedByName, lockedAt: result.lockedAt };
  }
}
