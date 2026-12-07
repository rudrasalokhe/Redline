import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../prisma.service';
import { EmailDelivery, EmailDeliveryError } from './email-delivery.service';
@Injectable()
export class EmailWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(EmailWorker.name);
  private timer?: NodeJS.Timeout;
  private running?: Promise<void>;
  constructor(private readonly prisma: PrismaService, private readonly delivery: EmailDelivery) {}
  onModuleInit() {
    const tick = () => { if (!this.running) this.running = this.processNext().catch(() => this.logger.warn('Email outbox unavailable; pending notifications will retry.')).finally(() => { this.running = undefined; }); };
    this.timer = setInterval(tick, 2000); tick();
  }
  async processNext() {
    const candidate = await this.prisma.emailNotification.findFirst({ where: { status: 'PENDING', nextAttemptAt: { lte: new Date() }, leaseUntil: { lte: new Date() } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    if (!candidate) return;
    const token = randomUUID();
    const claimed = await this.prisma.emailNotification.updateMany({ where: { id: candidate.id, status: 'PENDING', leaseUntil: { lte: new Date() } }, data: { leaseToken: token, leaseUntil: new Date(Date.now() + 60000) } });
    if (!claimed.count) return;
    const where = { id: candidate.id, leaseToken: token };
    if (!this.delivery.configured) {
      if (!candidate.consoleLoggedAt) this.logger.log(`Approval email queued (delivery not configured): ${candidate.id}`);
      await this.prisma.emailNotification.updateMany({ where, data: { consoleLoggedAt: candidate.consoleLoggedAt ?? new Date(), nextAttemptAt: new Date(Date.now() + 30000), leaseUntil: new Date(), leaseToken: null } });
      return;
    }
    try {
      const messageId = await this.delivery.send(candidate);
      await this.prisma.emailNotification.updateMany({ where, data: { status: 'SENT', sentAt: new Date(), providerMessageId: messageId, attempts: { increment: 1 }, lastError: null, leaseToken: null } });
    } catch (error) {
      const attempts = candidate.attempts + 1;
      const retryable = !(error instanceof EmailDeliveryError) || error.retryable;
      const failed = !retryable || attempts >= 8;
      await this.prisma.emailNotification.updateMany({ where, data: { status: failed ? 'FAILED' : 'PENDING', attempts, lastError: error instanceof EmailDeliveryError ? error.message : 'Email delivery failed.', nextAttemptAt: new Date(Date.now() + Math.min(3600000, 30000 * 2 ** (attempts - 1))), leaseUntil: new Date(), leaseToken: null } });
    }
  }
  async onModuleDestroy() { if (this.timer) clearInterval(this.timer); await this.running; }
}
