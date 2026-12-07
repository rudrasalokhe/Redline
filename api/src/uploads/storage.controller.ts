import { Body, Controller, Get, HttpCode, Put, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { pipeline } from 'node:stream/promises';
import { StorageService } from './storage.service';
@Controller('storage')
export class StorageController {
  constructor(private readonly storage: StorageService) {}
  @Put('upload') @HttpCode(204)
  async upload(@Query('token') token: string, @Req() req: Request, @Body() body: Buffer) {
    await this.storage.receive(token, req.headers['content-type'] ?? '', body);
  }
  @Get('read')
  async read(@Query('token') token: string, @Res() res: Response) {
    const image = await this.storage.read(token);
    res.setHeader('Content-Type', image.contentType);
    res.setHeader('Content-Length', image.size);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    try { await pipeline(image.stream, res); } catch { res.destroy(); }
  }
}
