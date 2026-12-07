import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium, expect } from '@playwright/test';
import { PrismaClient } from '@prisma/client';
import sharp from 'sharp';

process.loadEnvFile('api/.env');
const web = process.env.DEMO_WEB_URL ?? 'http://localhost:3100';
const apiUrl = process.env.DEMO_API_URL ?? 'http://localhost:3002';
const output = resolve(process.env.DEMO_OUTPUT ?? 'demo.mp4');
const directory = resolve('.local-storage/demo-recording');
const ffmpeg = process.env.FFMPEG_PATH ?? resolve('node_modules/@ffmpeg-installer/win32-x64/ffmpeg.exe');
const prisma = new PrismaClient();
let browser, context, user, video;
async function request(path, token, body) {
  const response = await fetch(`${apiUrl}${path}`, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  return response.json();
}
async function poster(revised) {
  return sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="640" viewBox="0 0 1200 640">
    <rect width="1200" height="640" fill="#e6e1d4"/><path d="M50 80H1150M50 560H1150" stroke="#394536"/>
    <text x="50" y="57" font-family="sans-serif" font-size="18" letter-spacing="3" fill="#394536">FORMA / COLLECTION 2026</text>
    <text x="50" y="260" font-family="sans-serif" font-size="90" letter-spacing="-5" fill="#29382d">Objects in</text>
    <text x="50" y="355" font-family="sans-serif" font-size="90" letter-spacing="-5" fill="#29382d">balance.</text>
    <text x="55" y="425" font-family="sans-serif" font-size="20" fill="#52614c">Considered forms. A quieter everyday.</text>
    <ellipse cx="925" cy="480" rx="170" ry="25" fill="#b3b39e"/>
    <rect x="${revised ? 810 : 780}" y="230" width="220" height="250" rx="110" fill="${revised ? '#ad6045' : '#6e8364'}"/>
    <circle cx="${revised ? 875 : 900}" cy="245" r="110" fill="${revised ? '#d09a77' : '#9caf8b'}"/>
    <path d="M${revised ? 810 : 780} 355H1030" stroke="#29382d" opacity=".3"/>
    <text x="50" y="600" font-family="monospace" font-size="16" fill="#394536">DESIGNED TO FEEL AT HOME.</text>
    <text x="1010" y="600" font-family="monospace" font-size="16" fill="#394536">STUDIO / 01</text>
  </svg>`)).png().toBuffer();
}
try {
  await mkdir(directory, { recursive: true });
  assert.equal((await fetch(web)).status, 200, 'Start the local app with npm run dev:local first.');
  user = await request('/auth/register', null, { name: 'Forma Studio', email: `demo-${randomUUID()}@example.com`, password: `Demo-${randomUUID()}!` });
  const token = user.access_token;
  const project = await request('/projects', token, { name: 'Forma / Brand campaign' });
  const asset = await request(`/projects/${project.id}/assets`, token, { name: 'Collection launch — Hero artwork' });
  const first = await poster(false);
  const revised = await poster(true);
  const signed = await request('/versions/upload-url', token, { assetId: asset.id, fileName: 'forma-v1.png', contentType: 'image/png', sizeBytes: first.length });
  assert.ok((await fetch(signed.uploadUrl, { method: 'PUT', headers: signed.headers, body: first })).ok);
  await request(`/assets/${asset.id}/versions`, token, { fileKey: signed.fileKey });
  await expect.poll(async () => (await request(`/assets/${asset.id}/versions`, token))[0].status, { timeout: 40000 }).toBe('READY');

  browser = await chromium.launch({ channel: 'chrome', headless: true });
  context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1, recordVideo: { dir: directory, size: { width: 1920, height: 1080 } } });
  await context.addInitScript(value => {
    localStorage.setItem('image-review-token', value);
    // Include a visible cursor in the browser video, without intercepting clicks.
    document.addEventListener('DOMContentLoaded', () => {
      const dot = document.createElement('div');
      dot.style.cssText = 'position:fixed;left:-30px;top:-30px;width:16px;height:16px;border:2px solid #252c25;border-radius:50%;background:#eaf0e288;pointer-events:none;z-index:2147483647;transform:translate(-50%,-50%)';
      document.body.append(dot);
      document.addEventListener('pointermove', event => { dot.style.left = `${event.clientX}px`; dot.style.top = `${event.clientY}px`; });
    });
  }, token);
  const page = await context.newPage();
  video = page.video();
  const pause = () => delay(2500);
  await page.goto(web); await pause();
  await page.goto(`${web}/projects`);
  await expect(page.getByRole('link', { name: project.name, exact: false })).toBeVisible(); await pause();

  console.log('Recording 1/4: opening a project and its artwork.');
  await page.getByRole('link', { name: project.name, exact: false }).click(); await pause();
  await page.getByRole('link', { name: asset.name, exact: false }).click();
  await expect(page.getByRole('button', { name: 'Add pin at center' })).toBeEnabled(); await pause();

  console.log('Recording 2/4: uploading a revised image.');
  await page.getByLabel('New version image', { exact: true }).setInputFiles({ name: 'forma-v2.png', mimeType: 'image/png', buffer: revised }); await pause();
  await page.getByRole('button', { name: 'Upload version', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Add pin at center' })).toBeEnabled({ timeout: 40000 });
  await expect(page.getByLabel('Version', { exact: true }).locator('option:checked')).toContainText('v2'); await pause();

  console.log('Recording 3/4: pinning precise feedback.');
  const canvas = page.getByTestId('image-wrapper');
  await canvas.scrollIntoViewIfNeeded(); await pause();
  const bounds = await canvas.boundingBox();
  await page.mouse.move(bounds.x + bounds.width * .72, bounds.y + bounds.height * .42, { steps: 25 });
  await page.mouse.click(bounds.x + bounds.width * .72, bounds.y + bounds.height * .42);
  await page.getByRole('textbox', { name: 'Comment', exact: true }).pressSequentially('Love this warmer palette. Ready for the final review.', { delay: 45 }); await pause();
  await page.getByRole('button', { name: 'Post comment', exact: true }).click();
  await expect(page.locator('.image-pin.pending')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Pin 1', exact: true })).toBeVisible(); await pause();

  console.log('Recording 4/4: comparing versions with the slider.');
  await page.getByRole('button', { name: 'Compare versions', exact: true }).click();
  const compare = page.getByTestId('compare-canvas');
  await compare.scrollIntoViewIfNeeded();
  await expect.poll(() => page.locator('.compare-canvas img').evaluateAll(images => images.every(image => image.complete && image.naturalWidth > 0))).toBe(true);
  await pause();
  const rect = await compare.boundingBox();
  await page.mouse.move(rect.x + rect.width * .5, rect.y + rect.height * .5, { steps: 20 });
  await page.mouse.down();
  for (const fraction of [.8, .2, .5]) { await page.mouse.move(rect.x + rect.width * fraction, rect.y + rect.height * .5, { steps: 70 }); await delay(1200); }
  await page.mouse.up(); await pause();
  await context.close(); context = null;
  const raw = await video.path();
  const result = spawnSync(ffmpeg, ['-y', '-i', raw, '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p', '-r', '30', '-movflags', '+faststart', '-an', output], { windowsHide: true, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(result.error?.message ?? result.stderr);
  console.log(`Saved 1920x1080 demo: ${output}`);
} finally {
  await context?.close(); await browser?.close();
  if (user) { await prisma.project.deleteMany({ where: { ownerId: user.user.id } }); await prisma.user.delete({ where: { id: user.user.id } }); }
  await prisma.$disconnect();
}
