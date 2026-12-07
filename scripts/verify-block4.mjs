import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import S3rver from 's3rver';
import sharp from 'sharp';
import { PrismaClient } from '@prisma/client';
import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { Queue } from 'bullmq';
import { chromium, expect } from '@playwright/test';
process.loadEnvFile('api/.env');
const root = process.cwd();
const prisma = new PrismaClient();
const suffix = randomUUID();
const emails = [`upload-${suffix}@example.com`, `outsider-${suffix}@example.com`];
const children = [];
let browser, server;
const logs = [];
const environment = { ...process.env, R2_ENDPOINT: 'http://127.0.0.1:4569', R2_BUCKET: 'test-images', R2_ACCESS_KEY_ID: 'S3RVER', R2_SECRET_ACCESS_KEY: 'S3RVER', PORT: '3002', WEB_ORIGIN: 'http://localhost:3100' };
const storage = new S3Client({ endpoint: environment.R2_ENDPOINT, region: 'auto', forcePathStyle: true, credentials: { accessKeyId: 'S3RVER', secretAccessKey: 'S3RVER' }, requestChecksumCalculation: 'WHEN_REQUIRED', responseChecksumValidation: 'WHEN_REQUIRED' });
const redis = new URL(process.env.REDIS_URL);
const queue = new Queue('image-processing', { connection: { host: redis.hostname, port: Number(redis.port || 6379), maxRetriesPerRequest: 1 } });
function start(file, args, cwd) {
  const child = spawn(process.execPath, [file, ...args], { cwd, env: environment, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  children.push(child);
  for (const stream of [child.stdout, child.stderr]) stream.on('data', data => { logs.push(String(data)); if (logs.length > 30) logs.shift(); });
  return child;
}
async function ready(url) {
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(url)).ok) return; } catch {}
    await delay(200);
  }
  throw new Error(`Server did not start: ${url}\n${logs.join('')}`);
}
async function request(path, token, body, status = body ? 201 : 200) {
  const response = await fetch(`http://localhost:3002${path}`, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  assert.equal(response.status, status, `${path}: ${await response.clone().text()}`);
  return response.json();
}
try {
  await queue.waitUntilReady();
  await mkdir('.local-storage', { recursive: true });
  const directory = await mkdtemp(resolve('.local-storage/test-'));
  const cors = '<CORSConfiguration><CORSRule><AllowedOrigin>http://localhost:3100</AllowedOrigin><AllowedMethod>PUT</AllowedMethod><AllowedMethod>GET</AllowedMethod><AllowedMethod>HEAD</AllowedMethod><AllowedHeader>*</AllowedHeader><ExposeHeader>ETag</ExposeHeader></CORSRule></CORSConfiguration>';
  server = new S3rver({ address: '127.0.0.1', port: 4569, directory, silent: true, resetOnClose: true, configureBuckets: [{ name: environment.R2_BUCKET, configs: [cors] }] });
  await server.run();
  start(resolve('api/dist/main.js'), [], resolve('api'));
  start(resolve('node_modules/next/dist/bin/next'), ['start', '-p', '3100'], resolve('web'));
  await Promise.all([ready('http://localhost:3002/health'), ready('http://localhost:3100/login')]);
  const user = await request('/auth/register', null, { email: emails[0], password: 'Review-test-123!', name: 'Uploader' });
  const other = await request('/auth/register', null, { email: emails[1], password: 'Review-test-123!', name: 'Outsider' });
  const token = user.access_token;
  const project = await request('/projects', token, { name: 'Upload test' });
  const asset = await request(`/projects/${project.id}/assets`, token, { name: 'Uploaded render' });
  const image = await sharp({ create: { width: 2400, height: 1600, channels: 3, background: '#71977e' } }).png().toBuffer();
  const signBody = { assetId: asset.id, fileName: 'render.png', contentType: 'image/png', sizeBytes: image.length };
  await request('/versions/upload-url', other.access_token, signBody, 404);
  await request('/versions/upload-url', token, { ...signBody, contentType: 'image/svg+xml' }, 400);
  await request('/versions/upload-url', token, { ...signBody, sizeBytes: 21 * 1024 * 1024 }, 400);
  const missing = await request('/versions/upload-url', token, signBody);
  await request(`/assets/${asset.id}/versions`, token, { fileKey: missing.fileKey }, 400);
  await request(`/assets/${asset.id}/versions`, token, { imageUrl: 'https://example.com/old.png' }, 400);
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage();
  await page.addInitScript(value => localStorage.setItem('image-review-token', value), token);
  await page.goto(`http://localhost:3100/projects/${project.id}/assets/${asset.id}`);
  await page.getByLabel('Image file', { exact: true }).setInputFiles({ name: 'render.png', mimeType: 'image/png', buffer: image });
  await page.getByRole('button', { name: 'Upload image', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Processing image…', exact: true })).toBeVisible({ timeout: 15000 });
  const processing = (await request(`/assets/${asset.id}`, token)).versions[0];
  assert.equal(processing.status, 'PROCESSING');
  const pending = await prisma.version.findUniqueOrThrow({ where: { id: processing.id } });
  assert.equal(pending.width, null);
  // Remove the initial queued job to prove recovery of the database/queue commit gap.
  const initialJob = await queue.getJob(processing.id);
  if (initialJob) await initialJob.remove();
  start(resolve('api/dist/worker.js'), [], resolve('api'));
  await expect(page.getByRole('img', { name: 'Uploaded render', exact: true })).toBeVisible({ timeout: 35000 });
  await expect.poll(() => page.getByRole('img', { name: 'Uploaded render' }).evaluate(img => img.complete && img.naturalWidth > 0)).toBe(true);
  const readyVersion = (await request(`/assets/${asset.id}`, token)).versions[0];
  assert.equal(readyVersion.status, 'READY'); assert.equal(readyVersion.width, 2400); assert.equal(readyVersion.height, 1600); assert.equal(readyVersion.format, 'png');
  assert.ok(readyVersion.thumbnailUrl.includes('X-Amz-Signature='));
  assert.equal(await page.getByRole('img').evaluate(img => img.naturalWidth), 1600);
  await page.reload();
  await expect(page.getByRole('img', { name: 'Uploaded render' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add pin at center' })).toBeVisible();
  await page.getByRole('button', { name: 'Add pin at center' }).click();
  await page.getByRole('textbox', { name: 'Comment', exact: true }).fill('Feedback on uploaded preview');
  await page.getByRole('button', { name: 'Post comment' }).click();
  await expect(page.locator('.image-pin.pending')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Pin 1', exact: true })).toBeVisible();
  const retried = await request(`/assets/${asset.id}/versions`, token, { fileKey: pending.uploadKey });
  assert.equal(retried.id, processing.id);
  await request(`/assets/${asset.id}/versions`, other.access_token, { fileKey: pending.uploadKey }, 404);
  const row = await prisma.version.findUniqueOrThrow({ where: { id: processing.id } });
  const original = await storage.send(new GetObjectCommand({ Bucket: environment.R2_BUCKET, Key: row.storageKey }));
  assert.deepEqual(Buffer.from(await original.Body.transformToByteArray()), image);
  // Invalid bytes produce a terminal error, never an endless processing spinner.
  await page.getByLabel('New version image', { exact: true }).setInputFiles({ name: 'bad.png', mimeType: 'image/png', buffer: Buffer.from('not-an-image') });
  await page.getByRole('button', { name: 'Upload version', exact: true }).click();
  await expect(page.locator('p.error[role="alert"]')).toContainText('Invalid or unsupported image', { timeout: 35000 });
  await page.reload();
  await expect(page.locator('p.error[role="alert"]')).toContainText('Invalid or unsupported image');
  const failed = (await request(`/assets/${asset.id}`, token)).versions[0];
  assert.equal(failed.status, 'FAILED');
  assert.equal(await prisma.activityLog.count({ where: { projectId: project.id, type: 'VERSION_UPLOADED' } }), 2);
  console.log('PASS (local S3 emulator): signed cross-origin browser PUT, PROCESSING → separate BullMQ worker → READY, sharp metadata/thumbnail, refresh, pins, corrupt-file failure, upload ownership, size/type validation, idempotency and queue-gap recovery. Live Cloudflare R2 is not verified by this test.');
} catch (error) {
  console.error(logs.join(''));
  throw error;
} finally {
  await browser?.close();
  for (const child of children.reverse()) { child.kill(); await Promise.race([new Promise(resolve => child.once('exit', resolve)), delay(2000)]); }
  const users = await prisma.user.findMany({ where: { email: { in: emails } }, select: { id: true } });
  const ids = users.map(user => user.id);
  const versions = await prisma.version.findMany({ where: { uploadedById: { in: ids } }, select: { id: true } });
  for (const version of versions) { const job = await queue.getJob(version.id); if (job) await job.remove().catch(() => {}); }
  await prisma.project.deleteMany({ where: { ownerId: { in: ids } } });
  await prisma.user.deleteMany({ where: { id: { in: ids } } });
  await queue.close(); await prisma.$disconnect(); storage.destroy(); await server?.close();
}
