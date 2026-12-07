import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { GridFSBucket, MongoClient } from 'mongodb';
import { MAX_UPLOAD_BYTES } from './upload.dto';
type Ticket = { key: string; purpose: 'upload' | 'read'; exp: number; contentType?: string; sizeBytes?: number };
@Injectable()
export class StorageService implements OnModuleDestroy {
  private readonly client: MongoClient;
  private connected?: Promise<GridFSBucket>;
  constructor(private readonly config: ConfigService) {
    this.client = new MongoClient(config.getOrThrow<string>('DATABASE_URL'), { maxPoolSize: 10, serverSelectionTimeoutMS: 10000, socketTimeoutMS: 30000 });
  }
  private bucket() {
    if (!this.connected) this.connected = this.client.connect().then(async () => {
      await this.client.db().collection('images.files').createIndex({ filename: 1 }, { unique: true });
      await this.client.db().collection('images.files').createIndex({ 'metadata.temporary': 1, uploadDate: 1 });
      return new GridFSBucket(this.client.db(), { bucketName: 'images' });
    }).catch(error => { this.connected = undefined; throw error; });
    return this.connected;
  }
  private sign(ticket: Ticket) {
    const payload = Buffer.from(JSON.stringify(ticket)).toString('base64url');
    const signature = createHmac('sha256', this.config.getOrThrow<string>('JWT_SECRET')).update(`gridfs:${payload}`).digest('base64url');
    return `${this.config.getOrThrow<string>('API_PUBLIC_URL').replace(/\/$/, '')}/storage/${ticket.purpose}?token=${payload}.${signature}`;
  }
  verify(token: string, purpose: Ticket['purpose']): Ticket {
    if (typeof token !== 'string' || token.length > 4096) throw new ForbiddenException('Invalid storage link');
    const [payload, signature, extra] = token.split('.');
    const expected = createHmac('sha256', this.config.getOrThrow<string>('JWT_SECRET')).update(`gridfs:${payload}`).digest();
    const actual = Buffer.from(signature ?? '', 'base64url');
    if (extra || actual.length !== expected.length || !timingSafeEqual(actual, expected)) throw new ForbiddenException('Invalid storage link');
    let ticket: Ticket;
    try { ticket = JSON.parse(Buffer.from(payload, 'base64url').toString()); } catch { throw new ForbiddenException('Invalid storage link'); }
    if (ticket.purpose !== purpose || typeof ticket.key !== 'string' || !Number.isFinite(ticket.exp) || ticket.exp <= Date.now()) throw new ForbiddenException('Storage link expired or invalid');
    return ticket;
  }
  async signUpload(key: string, contentType: string, sizeBytes: number) { return this.sign({ key, purpose: 'upload', contentType, sizeBytes, exp: Date.now() + 300000 }); }
  async signRead(key: string) { return this.sign({ key, purpose: 'read', exp: Date.now() + 3600000 }); }
  private async file(key: string) {
    const file = await (await this.bucket()).find({ filename: key }).next();
    if (!file) throw new NotFoundException('Image not found');
    return file;
  }
  async receive(token: string, contentType: string, body: Buffer) {
    const ticket = this.verify(token, 'upload');
    if (!Buffer.isBuffer(body) || !body.length || body.length > MAX_UPLOAD_BYTES || body.length !== ticket.sizeBytes || contentType !== ticket.contentType) throw new BadRequestException('Uploaded file does not match the upload request');
    await this.put(ticket.key, body, contentType);
  }
  async head(key: string) { const file = await this.file(key); return { ContentLength: file.length, ContentType: String(file.metadata?.contentType), ETag: String(file.metadata?.etag) }; }
  async download(key: string, etag: string) {
    const file = await this.file(key);
    if (file.metadata?.etag !== etag || file.length > MAX_UPLOAD_BYTES) throw new BadRequestException('Image changed or exceeds size limit');
    const parts: Buffer[] = []; let size = 0;
    for await (const part of (await this.bucket()).openDownloadStream(file._id)) {
      size += part.length;
      if (size > MAX_UPLOAD_BYTES) throw new BadRequestException('Image exceeds size limit');
      parts.push(Buffer.from(part));
    }
    return Buffer.concat(parts);
  }
  async read(token: string) {
    const ticket = this.verify(token, 'read'); const file = await this.file(ticket.key);
    return { stream: (await this.bucket()).openDownloadStream(file._id), contentType: String(file.metadata?.contentType), size: file.length };
  }
  async put(key: string, body: Buffer, contentType: string) {
    const bucket = await this.bucket(); const etag = createHash('sha256').update(body).digest('hex');
    const prior = await bucket.find({ filename: key }).next();
    if (prior) { if (prior.metadata?.etag === etag) return; throw new ConflictException('Stored images cannot be overwritten'); }
    const stream = bucket.openUploadStream(key, { metadata: { contentType, etag, temporary: key.startsWith('uploads/') } });
    try { await pipeline(Readable.from([body]), stream); }
    catch (error) {
      await stream.abort().catch(() => undefined);
      if ((error as { code?: number }).code === 11000) {
        const winner = await bucket.find({ filename: key }).next();
        if (winner?.metadata?.etag === etag) return;
        throw new ConflictException('Stored images cannot be overwritten');
      }
      throw error;
    }
  }
  async cleanupTemporary() {
    const bucket = await this.bucket();
    const cursor = bucket.find({ 'metadata.temporary': true, uploadDate: { $lt: new Date(Date.now() - 86400000) } }).limit(100);
    for await (const file of cursor) await bucket.delete(file._id);
  }
  async onModuleDestroy() { await this.client.close(); }
}
