import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { PrismaModule } from './prisma.module';
import { JobsModule } from './uploads/jobs.module';
import { StorageModule } from './uploads/storage.module';
import { ImageWorker } from './uploads/image.worker';
import { EmailWorker } from './notifications/email.worker';
import { EmailDelivery } from './notifications/email-delivery.service';
@Module({ imports: [ConfigModule.forRoot({ isGlobal: true }), PrismaModule, JobsModule, StorageModule], providers: [ImageWorker, EmailWorker, EmailDelivery] })
class WorkerModule {}
async function bootstrap() {
  const app = await NestFactory.createApplicationContext(WorkerModule);
  app.enableShutdownHooks();
}
void bootstrap();
