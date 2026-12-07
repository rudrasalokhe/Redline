import 'reflect-metadata';
import { raw } from 'express';
import { MAX_UPLOAD_BYTES } from './uploads/upload.dto';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { ValidationPipe } from '@nestjs/common';
async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.use('/storage/upload', raw({ type: () => true, limit: MAX_UPLOAD_BYTES }));
  app.enableCors({ origin: process.env.WEB_ORIGIN ?? 'http://localhost:3000' });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  app.enableShutdownHooks();
  await app.listen(Number(process.env.PORT ?? 3002));
}
void bootstrap();
