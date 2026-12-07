import { readFile, writeFile, mkdir, access } from 'node:fs/promises';
import { resolve } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium, expect } from '@playwright/test';
import { PrismaClient } from '@prisma/client';
import sharp from 'sharp';
process.loadEnvFile('api/.env');
const flag = process.argv.indexOf('--api-key-file');
const key = flag >= 0 ? (await readFile(process.argv[flag + 1], 'utf8')).trim() : process.env.SARVAM_API_KEY;
const scenes = JSON.parse(await readFile('scripts/redline-tour-scenes.json', 'utf8'));
const root = resolve('.local-storage/redline-tour');
const ffmpeg = resolve('node_modules/@ffmpeg-installer/win32-x64/ffmpeg.exe');
const web = 'http://localhost:3100';
const db = new PrismaClient();
const emailSuffix = randomUUID().slice(0, 8);
const password = `Redline-${randomUUID()}!`;
const emails = ['maya', 'jordan', 'sam'].map(name => `${name}-${emailSuffix}@example.com`);
const users = [];
const chapters = [];
let browser, context, project, asset, v1, v2, firstPin, clientPin, shareToken;
let owner, editor, viewer, clientState;
const pause = (ms = 1100) => delay(ms);
function ff(args, allowFailure = false) {
  const result = spawnSync(ffmpeg, args, { windowsHide: true, encoding: 'utf8' });
  if (result.error || (!allowFailure && result.status !== 0)) throw new Error(result.error?.message ?? result.stderr);
  return result;
}
function duration(file) {
  const result = ff(['-hide_banner', '-i', file], true);
  const m = result.stderr.match(/Duration: (\d+):(\d+):([\d.]+)/);
  if (!m) throw new Error(`No duration for ${file}`);
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}
async function request(path, token, body) {
  const r = await fetch(`http://localhost:3002${path}`, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
  return r.json();
}
async function speech(scene) {
  const hash = createHash('sha256').update(scene.text + '|ashwin_en_sports|bulbul:v4-flash').digest('hex').slice(0, 16);
  const file = resolve(root, `${scene.id}-${hash}.wav`);
  try { await access(file); } catch {
    if (!key) throw new Error('Provide SARVAM_API_KEY or --api-key-file <private file>.');
    const r = await fetch('https://api.sarvam.ai/text-to-speech', { method: 'POST', signal: AbortSignal.timeout(90000), headers: { 'api-subscription-key': key, 'Content-Type': 'application/json' }, body: JSON.stringify({ text: scene.text, language_code: 'en-IN', speaker: 'ashwin_en_sports', model: 'bulbul:v4-flash', pace: 1, temperature: .4, speech_sample_rate: 48000, output_audio_codec: 'wav' }) });
    if (!r.ok) throw new Error(`Sarvam HTTP ${r.status}; response and key withheld.`);
    const result = await r.json();
    if (result.audios?.length !== 1) throw new Error('Expected one speech chunk');
    await writeFile(file, Buffer.from(result.audios[0], 'base64'));
  }
  return { file, seconds: duration(file) };
}
async function artwork(revised) {
  return sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="640"><rect width="1200" height="640" fill="#e6e1d4"/><path d="M50 80H1150M50 560H1150" stroke="#394536"/><text x="50" y="57" font-family="Arial" font-size="18" letter-spacing="3" fill="#394536">FORMA / COLLECTION 2026</text><text x="50" y="260" font-family="Arial" font-size="88" letter-spacing="-5" fill="#29382d">Objects in</text><text x="50" y="355" font-family="Arial" font-size="88" letter-spacing="-5" fill="#29382d">balance.</text><text x="55" y="425" font-family="Arial" font-size="20" fill="#52614c">Considered forms. A quieter everyday.</text><ellipse cx="925" cy="480" rx="170" ry="25" fill="#b3b39e"/><rect x="${revised ? 810 : 780}" y="230" width="220" height="250" rx="110" fill="${revised ? '#ad6045' : '#6e8364'}"/><circle cx="${revised ? 875 : 900}" cy="245" r="110" fill="${revised ? '#d09a77' : '#9caf8b'}"/><text x="50" y="600" font-family="monospace" font-size="16" fill="#394536">DESIGNED TO FEEL AT HOME.</text></svg>`)).png().toBuffer();
}
async function scene(id, url, user, action, setup) {
  const info = scenes.find(s => s.id === id);
  const voice = await speech(info);
  context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, recordVideo: { dir: root, size: { width: 1920, height: 1080 } }, ...(user === 'client' && clientState ? { storageState: clientState } : {}) });
  if (user && user !== 'client') await context.addInitScript(token => localStorage.setItem('image-review-token', token), user.access_token);
  await context.addInitScript(() => document.addEventListener('DOMContentLoaded', () => {
    const cursor = document.createElement('div');
    cursor.style.cssText = 'position:fixed;left:-40px;top:-40px;width:16px;height:16px;border:2px solid #252c25;border-radius:50%;background:#eaf0e288;pointer-events:none;z-index:2147483647;transform:translate(-50%,-50%)';
    document.body.append(cursor);
    document.addEventListener('pointermove', e => { cursor.style.left = `${e.clientX}px`; cursor.style.top = `${e.clientY}px`; });
  }));
  const page = await context.newPage();
  const epoch = Date.now();
  const video = page.video();
  await page.goto(url, { waitUntil: 'networkidle' });
  if (setup) await setup(page);
  await pause(400);
  const start = (Date.now() - epoch) / 1000;
  const began = Date.now();
  console.log(`Recording ${chapters.length + 1}/${scenes.length}: ${info.title} (${voice.seconds.toFixed(1)}s narration)`);
  await pause(650);
  await action(page);
  const elapsed = (Date.now() - began) / 1000;
  const length = Math.max(voice.seconds + 1.7, elapsed + 1.5, 9);
  await pause(Math.max(0, length * 1000 - (Date.now() - began)));
  if (user === 'client') clientState = await context.storageState();
  await context.close(); context = null;
  const raw = await video.path();
  const file = resolve(root, `${String(chapters.length + 1).padStart(2, '0')}-${id}.mp4`);
  ff(['-y', '-ss', start.toFixed(3), '-i', raw, '-i', voice.file, '-map', '0:v:0', '-map', '1:a:0', '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11,adelay=500,apad', '-t', length.toFixed(3), '-c:v', 'libx264', '-preset', 'fast', '-crf', '20', '-pix_fmt', 'yuv420p', '-r', '30', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-movflags', '+faststart', file]);
  chapters.push({ id, title: info.title, text: info.text, file, duration: duration(file) });
}
async function reviewReady(page) { await expect(page.getByRole('button', { name: 'Add pin at center' })).toBeVisible(); }
async function postPin(page, text) {
  await page.getByRole('button', { name: 'Add pin at center' }).click();
  await page.getByRole('textbox', { name: 'Comment', exact: true }).pressSequentially(text, { delay: 25 }); await pause();
  await page.getByRole('button', { name: 'Post comment', exact: true }).click();
  await expect(page.locator('.image-pin.pending')).toHaveCount(0); await pause();
}
try {
  await mkdir(root, { recursive: true });
  // Generate voice first. Cached by text and voice so a recording rerun does not spend credits again.
  for (const info of scenes) { const audio = await speech(info); console.log(`Voice ready: ${info.title} (${audio.seconds.toFixed(1)}s)`); }
  for (const [i, name] of ['Maya Chen', 'Jordan Lee', 'Sam Patel'].entries()) users.push(await request('/auth/register', null, { name, email: emails[i], password }));
  [owner, editor, viewer] = users;
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  await scene('welcome', web, null, async page => { await page.mouse.move(600, 350, { steps: 20 }); await pause(1500); await page.evaluate(() => window.scrollTo({ top: 250, behavior: 'smooth' })); });
  await scene('accounts', `${web}/register`, null, async page => {
    await pause(2200); await page.getByRole('link', { name: 'Log in', exact: true }).click();
    await page.getByLabel('Email', { exact: true }).fill(emails[0]); await page.getByLabel('Password', { exact: true }).fill(password); await pause();
    await page.getByRole('button', { name: 'Log in', exact: true }).click(); await expect(page.getByRole('heading', { name: 'Your projects' })).toBeVisible();
  });
  await scene('projects', `${web}/projects`, owner, async page => {
    await page.getByLabel('New project', { exact: true }).pressSequentially('Forma / Brand campaign', { delay: 35 }); await pause(); await page.getByRole('button', { name: 'Create project', exact: true }).click();
    await expect(page.getByRole('link', { name: 'Forma / Brand campaign', exact: false })).toBeVisible();
    project = (await request('/projects', owner.access_token))[0];
    await page.getByRole('link', { name: project.name, exact: false }).click();
  });
  const first = await artwork(false), revised = await artwork(true);
  await scene('assets', `${web}/projects/${project.id}`, owner, async page => {
    await page.getByLabel('New asset', { exact: true }).fill('Collection launch — Hero artwork'); await page.getByRole('button', { name: 'Add asset', exact: true }).click();
    await expect(page.getByRole('link', { name: 'Collection launch — Hero artwork', exact: false })).toBeVisible();
    asset = (await request(`/projects/${project.id}/assets`, owner.access_token))[0];
    await page.getByRole('link', { name: asset.name, exact: false }).click(); await pause();
    await page.getByLabel('Image file', { exact: true }).setInputFiles({ name: 'forma-v1.png', mimeType: 'image/png', buffer: first }); await pause(); await page.getByRole('button', { name: 'Upload image', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Add pin at center' })).toBeEnabled({ timeout: 40000 });
    v1 = (await request(`/assets/${asset.id}/versions`, owner.access_token))[0];
  });
  const assetUrl = `${web}/projects/${project.id}/assets/${asset.id}`;
  await scene('feedback', assetUrl, owner, async page => {
    await postPin(page, 'Try a warmer palette for the final campaign.');
    firstPin = (await request(`/versions/${v1.id}/pins`, owner.access_token))[0];
    await page.getByRole('button', { name: 'Pin 1', exact: true }).click(); await page.getByRole('textbox', { name: 'Reply', exact: true }).fill('I will update the artwork in version two.'); await pause(); await page.getByRole('button', { name: 'Add reply', exact: true }).click();
  }, reviewReady);
  await scene('resolve', assetUrl, owner, async page => {
    await page.getByRole('button', { name: 'Pin 1', exact: true }).click(); await page.getByRole('button', { name: 'Resolve', exact: true }).click(); await pause(2000);
    await page.getByRole('button', { name: 'Reopen', exact: true }).click(); await pause(); await page.reload(); await expect(page.getByRole('button', { name: 'Pin 1', exact: true })).toBeVisible();
  }, reviewReady);
  await scene('revisions', assetUrl, owner, async page => {
    await page.getByLabel('New version image', { exact: true }).setInputFiles({ name: 'forma-v2.png', mimeType: 'image/png', buffer: revised }); await pause(); await page.getByRole('button', { name: 'Upload version', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Add pin at center' })).toBeEnabled({ timeout: 40000 });
    await expect(page.getByLabel('Version', { exact: true }).locator('option:checked')).toContainText('v2');
    v2 = (await request(`/assets/${asset.id}/versions`, owner.access_token))[0];
  }, reviewReady);
  await scene('versions', assetUrl, owner, async page => {
    await page.getByLabel('Version', { exact: true }).selectOption(v1.id); await expect(page.locator('.image-pin')).toHaveCount(1); await pause(2500);
    await page.getByLabel('Version', { exact: true }).selectOption(v2.id); await expect(page.locator('.image-pin')).toHaveCount(0); await pause();
  }, reviewReady);
  // Resolve v1 so comparison can demonstrate a real resolved-feedback summary.
  await fetch(`http://localhost:3002/pins/${firstPin.id}`, { method: 'PATCH', headers: { Authorization: `Bearer ${owner.access_token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ resolved: true }) });
  await scene('compare', assetUrl, owner, async page => {
    await page.getByRole('button', { name: 'Compare versions', exact: true }).click(); const canvas = page.getByTestId('compare-canvas'); await canvas.scrollIntoViewIfNeeded(); await pause(1400);
    const box = await canvas.boundingBox(); await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down();
    for (const fraction of [.85, .15, .5]) { await page.mouse.move(box.x + box.width * fraction, box.y + box.height / 2, { steps: 60 }); await pause(900); } await page.mouse.up();
  }, reviewReady);
  await scene('team', `${web}/projects/${project.id}`, owner, async page => {
    await page.getByRole('button', { name: 'Team', exact: true }).click(); await page.getByLabel('Teammate email').fill(emails[1]); await pause(); await page.getByRole('button', { name: 'Add team member' }).click(); await expect(page.getByLabel('Role for Jordan Lee')).toBeVisible();
    await page.getByLabel('Teammate email').fill(emails[2]); await page.getByLabel('Role', { exact: true }).selectOption('VIEWER'); await pause(); await page.getByRole('button', { name: 'Add team member' }).click(); await expect(page.getByLabel('Role for Sam Patel')).toBeVisible();
    await page.getByLabel('Role for Sam Patel').selectOption('EDITOR'); await pause(); await page.getByLabel('Role for Sam Patel').selectOption('VIEWER'); await pause();
  });
  await scene('editor', `${web}/projects/${project.id}`, editor, async page => {
    await page.getByLabel('New asset', { exact: true }).fill('Social crop — Campaign adaptation'); await page.getByRole('button', { name: 'Add asset', exact: true }).click(); await pause();
    await page.getByRole('link', { name: asset.name, exact: false }).click(); await expect(page.getByRole('button', { name: 'Add pin at center' })).toBeEnabled(); await postPin(page, 'The revised palette works well across the campaign.');
  });
  await scene('viewer', `${web}/projects`, viewer, async page => {
    await page.getByRole('link', { name: project.name, exact: false }).click(); await pause(1800); await page.getByRole('link', { name: asset.name, exact: false }).click();
    await expect(page.getByRole('button', { name: 'Add pin at center' })).toBeDisabled(); await pause(); await page.getByLabel('Version', { exact: true }).selectOption(v1.id); await pause();
  });
  await scene('share', assetUrl, owner, async page => {
    await page.getByRole('button', { name: 'Share with client', exact: true }).click(); const field = page.getByLabel('Client review link'); await expect(field).toBeVisible(); const url = await field.inputValue(); shareToken = new URL(url).pathname.split('/').pop(); await field.click(); await pause();
  }, reviewReady);
  const clientUrl = `${web}/review/${shareToken}`;
  await scene('client', clientUrl, 'client', async page => {
    await page.getByLabel('Your name', { exact: true }).pressSequentially('Alex Morgan', { delay: 50 }); await pause(); await page.getByRole('button', { name: 'Start review', exact: true }).click(); await expect(page.getByRole('button', { name: 'Add pin at center' })).toBeEnabled();
    await postPin(page, 'The warmer colors look great. Ready for sign-off.');
    const pins = (await request(`/review/${shareToken}`)).versions.find(v => v.id === v2.id).pins; clientPin = pins.find(pin => pin.comments.some(c => c.clientName === 'Alex Morgan'));
    await page.getByRole('button', { name: 'Pin 2', exact: true }).click(); await page.getByRole('textbox', { name: 'Reply', exact: true }).fill('Thank you for making the update.'); await page.getByRole('button', { name: 'Add reply', exact: true }).click();
  });
  await scene('client-feedback', assetUrl, owner, async page => {
    await page.getByRole('button', { name: 'Pin 2', exact: true }).click(); await expect(page.getByText('Alex Morgan', { exact: true }).first()).toBeVisible(); await pause(1800);
    await page.getByRole('textbox', { name: 'Reply', exact: true }).fill('Thanks, Alex. The final artwork is ready for your approval.'); await page.getByRole('button', { name: 'Add reply', exact: true }).click(); await pause(); await page.getByRole('button', { name: 'Resolve', exact: true }).click();
  }, reviewReady);
  await scene('approve', clientUrl, 'client', async page => {
    await page.getByRole('button', { name: 'Pin 2', exact: true }).click(); await pause(1800); await page.getByRole('button', { name: 'Approve this version', exact: true }).click();
    await expect(page.getByText('Approved by Alex Morgan', { exact: false })).toBeVisible(); await expect(page.getByRole('button', { name: 'Add pin at center' })).toBeDisabled();
  });
  await scene('notifications', assetUrl, owner, async page => {
    await expect(page.getByText('Approved · This version is locked', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Pin 2, resolved', exact: true }).click(); await page.getByRole('button', { name: 'Add reply', exact: true }).scrollIntoViewIfNeeded(); await pause();
    const email = await db.emailNotification.findUniqueOrThrow({ where: { versionId: v2.id } });
    if (!['PENDING', 'SENT'].includes(email.status)) throw new Error('Approval notification did not queue');
  }, reviewReady);
  await scene('activity', `${web}/projects/${project.id}`, owner, async page => {
    await page.getByRole('button', { name: 'Activity', exact: true }).click(); await expect(page.locator('.activity-timeline li').first()).toBeVisible(); await pause(1800);
    await page.getByLabel('Filter by asset').selectOption(asset.id); await pause(2000); await page.evaluate(() => window.scrollBy({ top: 580, behavior: 'smooth' })); await pause(1800); await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' }));
  });
  await scene('remove', `${web}/projects/${project.id}`, owner, async page => {
    await page.getByRole('button', { name: 'Team', exact: true }).click(); await expect(page.getByLabel('Role for Sam Patel')).toBeVisible(); await pause();
    await page.getByRole('button', { name: 'Remove Sam Patel', exact: true }).click(); await expect(page.getByText(emails[2], { exact: true })).toHaveCount(0); await pause();
  });
  await scene('finish', web, null, async page => { await page.mouse.move(660, 480, { steps: 30 }); await pause(1800); await page.evaluate(() => window.scrollTo({ top: 240, behavior: 'smooth' })); });
  const list = resolve(root, 'clips.txt');
  await writeFile(list, chapters.map(chapter => `file '${chapter.file.replaceAll('\\', '/')}'`).join('\n'));
  const output = resolve('Redline-full-product-demo.mp4');
  ff(['-y', '-f', 'concat', '-safe', '0', '-i', list, '-vf', 'fps=30', '-c:v', 'libx264', '-preset', 'fast', '-crf', '20', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', output]);
  let cursor = 0;
  await writeFile('Redline-demo-chapters.txt', chapters.map(chapter => { const seconds = cursor; cursor += chapter.duration; return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')} ${chapter.title}\n${chapter.text}\n`; }).join('\n'));
  console.log(`FINISHED: ${output}; ${duration(output).toFixed(1)} seconds, ${chapters.length} narrated chapters.`);
} finally {
  await context?.close(); await browser?.close();
  if (users.length) { await db.project.deleteMany({ where: { ownerId: { in: users.map(user => user.user.id) } } }); await db.user.deleteMany({ where: { id: { in: users.map(user => user.user.id) } } }); }
  await db.$disconnect();
}
