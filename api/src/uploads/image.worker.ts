import { Injectable, Logger, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { PrismaService } from '../prisma.service';
import { StorageService } from './storage.service';
class InvalidImage extends Error {}
@Injectable()
export class ImageWorker implements OnModuleInit, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  private running?: Promise<void>;
  private stopped = false;
  private lastCleanup = 0;
  private readonly logger = new Logger(ImageWorker.name);
  constructor(private readonly prisma: PrismaService, private readonly storage: StorageService) {}
  onModuleInit() {
    const tick = () => { if (!this.running && !this.stopped) this.running = this.recover().catch(() => this.logger.warn('Image processing will retry when MongoDB is available.')).finally(() => { this.running = undefined; }); };
    this.timer = setInterval(tick, 2000); tick();
    this.logger.log('MongoDB image worker started as a separate process');
  }
  private async recover() {
    const pending = await this.prisma.version.findMany({ where: { status: 'PROCESSING', processingLeaseUntil: { lte: new Date() } }, orderBy: { createdAt: 'asc' }, take: 10 });
    for (const version of pending) {
      if (this.stopped) break;
      const token = randomUUID();
      const claimed = await this.prisma.version.updateMany({ where: { id: version.id, status: 'PROCESSING', processingLeaseUntil: { lte: new Date() } }, data: { processingToken: token, processingLeaseUntil: new Date(Date.now() + 120000), processingAttempts: { increment: 1 } } });
      if (!claimed.count) continue;
      const where = { id: version.id, status: 'PROCESSING' as const, processingToken: token };
      try {
        if (!version.sourceETag) throw new InvalidImage('Missing upload reference');
        const data = await this.storage.download(version.uploadKey, version.sourceETag);
        let metadata; let thumbnail: Buffer;
        try {
          metadata = await sharp(data, { limitInputPixels: 40_000_000, animated: false }).metadata();
          if (!metadata.width || !metadata.height || !['jpeg', 'png', 'webp', 'heif', 'avif'].includes(metadata.format ?? '') || (metadata.pages ?? 1) > 1) throw new Error('Unsupported image');
          thumbnail = await sharp(data, { limitInputPixels: 40_000_000, animated: false }).rotate().resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true }).webp({ quality: 82 }).toBuffer();
        } catch { throw new InvalidImage('Invalid or unsupported image. Use a static JPEG, PNG, WebP or AVIF under 40 megapixels.'); }
        const format = metadata.format === 'heif' ? 'avif' : metadata.format!;
        const mimeType = format === 'jpeg' ? 'image/jpeg' : `image/${format}`;
        const storageKey = `versions/${version.id}/original`, thumbnailKey = `versions/${version.id}/thumbnail.webp`;
        await this.storage.put(storageKey, data, mimeType);
        await this.storage.put(thumbnailKey, thumbnail, 'image/webp');
        const swapped = metadata.orientation && metadata.orientation >= 5 && metadata.orientation <= 8;
        await this.prisma.version.updateMany({ where, data: { storageKey, thumbnailKey, width: swapped ? metadata.height : metadata.width, height: swapped ? metadata.width : metadata.height, format, mimeType, status: 'READY', processingError: null, processingToken: null } });
      } catch (error) {
        const terminal = error instanceof InvalidImage || version.processingAttempts + 1 >= 3;
        await this.prisma.version.updateMany({ where, data: { status: terminal ? 'FAILED' : 'PROCESSING', processingToken: null, processingLeaseUntil: new Date(Date.now() + 5000 * 2 ** version.processingAttempts), processingError: terminal ? error instanceof InvalidImage ? error.message : 'Image processing failed. Please upload the image again.' : null } });
      }
    }
    if (Date.now() - this.lastCleanup > 60000) { await this.storage.cleanupTemporary(); this.lastCleanup = Date.now(); }
  }
  async onModuleDestroy() { this.stopped = true; if (this.timer) clearInterval(this.timer); await this.running; }
}
