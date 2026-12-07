import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium, expect } from '@playwright/test';
import { PrismaClient } from '@prisma/client';
import sharp from 'sharp';
process.loadEnvFile('api/.env');
const db = new PrismaClient();
const emails = [`activity-${randomUUID()}@example.com`, `activity-other-${randomUUID()}@example.com`];
let browser;
async function request(path, token, body, status = body ? 201 : 200, method = body ? 'POST' : 'GET') {
  const response = await fetch(`http://localhost:3002${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  assert.equal(response.status, status, `${path}: ${await response.clone().text()}`);
  return response.json();
}
try {
  for (let i = 0; i < 40; i++) {
    try { if ((await fetch('http://localhost:3002/health')).ok) break; } catch {}
    await delay(250);
  }
  const user = await request('/auth/register', null, { email: emails[0], name: 'Maya', password: 'Review-test-123!' });
  const outsider = await request('/auth/register', null, { email: emails[1], name: 'Outsider', password: 'Review-test-123!' });
  const token = user.access_token;
  const project = await request('/projects', token, { name: 'Campaign story' });
  const asset = await request(`/projects/${project.id}/assets`, token, { name: 'Homepage design' });
  const otherAsset = await request(`/projects/${project.id}/assets`, token, { name: 'Other asset' });
  async function upload(color) {
    const image = await sharp({ create: { width: 600, height: 400, channels: 3, background: color } }).png().toBuffer();
    const signed = await request('/versions/upload-url', token, { assetId: asset.id, fileName: 'design.png', contentType: 'image/png', sizeBytes: image.length });
    const put = await fetch(signed.uploadUrl, { method: 'PUT', headers: signed.headers, body: image });
    assert.ok(put.ok);
    const version = await request(`/assets/${asset.id}/versions`, token, { fileKey: signed.fileKey });
    await request(`/assets/${asset.id}/versions`, token, { fileKey: signed.fileKey }); // Retry does not duplicate upload events.
    for (let i = 0; i < 30; i++) {
      const current = (await request(`/assets/${asset.id}/versions`, token)).find(v => v.id === version.id);
      if (current.status === 'READY') return current;
      assert.notEqual(current.status, 'FAILED');
      await delay(1000);
    }
    throw new Error('Image processing timed out');
  }
  const v1 = await upload('#71977e');
  const share = await request(`/assets/${asset.id}/share`, token, undefined, 201, 'POST');
  let thirdPin;
  for (let i = 1; i <= 3; i++) thirdPin = await request(`/review/${share.token}/pins`, null, { versionId: v1.id, clientName: 'Rahul', x: i * 20, y: 40, body: `Client feedback ${i}` });
  await request(`/review/${share.token}/comments`, null, { pinId: thirdPin.id, clientName: 'Rahul', body: 'Please adjust this before approving' });
  await request(`/pins/${thirdPin.id}/comments`, token, { body: 'I will fix this in v2' });
  const v2 = await upload('#cc6633');
  await request(`/pins/${thirdPin.id}`, token, { resolved: true }, 200, 'PATCH');
  await request(`/pins/${thirdPin.id}`, token, { resolved: true }, 200, 'PATCH'); // No duplicate resolve event.
  await request(`/pins/${thirdPin.id}`, token, { resolved: false }, 200, 'PATCH');
  await request(`/pins/${thirdPin.id}`, token, { resolved: true }, 200, 'PATCH');
  await request(`/review/${share.token}/pins`, null, { versionId: v2.id, clientName: 'Rahul', x: 50, y: 50, body: 'This looks good now' });
  await request(`/review/${share.token}/approve`, null, { versionId: v2.id, clientName: 'Rahul' });
  await request(`/review/${share.token}/approve`, null, { versionId: v2.id, clientName: 'Rahul' });
  const path = `/projects/${project.id}/activity`;
  const feed = await request(path, token);
  assert.equal(feed[0].action, 'VERSION_APPROVED');
  for (let i = 1; i < feed.length; i++) assert.ok(new Date(feed[i - 1].time) >= new Date(feed[i].time));
  assert.deepEqual([...feed].reverse().map(row => row.action), [
    'PROJECT_CREATED', 'ASSET_CREATED', 'ASSET_CREATED', 'VERSION_UPLOADED', 'SHARE_CREATED',
    'PIN_CREATED', 'PIN_CREATED', 'PIN_CREATED', 'COMMENT_CREATED', 'COMMENT_CREATED',
    'VERSION_UPLOADED', 'PIN_RESOLVED', 'PIN_REOPENED', 'PIN_RESOLVED', 'PIN_CREATED', 'VERSION_APPROVED',
  ]);
  const third = feed.find(row => row.action === 'PIN_CREATED' && row.target.pinNumber === 3);
  assert.equal(third.description, 'added pin #3 on v1');
  assert.deepEqual(third.actor, { name: 'Rahul', type: 'client' });
  assert.equal(third.target.assetName, asset.name);
  assert.equal(feed.find(row => row.action === 'COMMENT_CREATED' && row.actor.type === 'user').target.pinNumber, 3);
  assert.equal(feed.find(row => row.action === 'COMMENT_CREATED' && row.actor.type === 'user').target.versionNumber, 1);
  assert.ok(!JSON.stringify(feed).includes(share.token));
  assert.ok(!JSON.stringify(feed).includes(user.user.email));
  const filtered = await request(`${path}?assetId=${asset.id}`, token);
  assert.equal(filtered.length, feed.length - 2);
  assert.ok(filtered.every(row => row.target.assetId === asset.id));
  await request(path, outsider.access_token, undefined, 404);
  await request(path, null, undefined, 401);
  await request(`${path}?assetId=no`, token, undefined, 400);
  await request(`${path}?assetId=${randomUUID()}`, token, undefined, 404);
  // Historical timestamps display relative time, with exact time in the tooltip.
  const projectEvent = feed.find(row => row.action === 'PROJECT_CREATED');
  await db.activityLog.update({ where: { id: projectEvent.id }, data: { createdAt: new Date(Date.now() - 2 * 3600000 - 1000) } });
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage();
  await page.addInitScript(value => localStorage.setItem('image-review-token', value), token);
  await page.goto(`http://localhost:3100/projects/${project.id}`);
  await page.getByRole('button', { name: 'Activity', exact: true }).click();
  await expect(page.locator('.activity-timeline li')).toHaveCount(feed.length);
  await expect(page.getByText('Rahul (client) added pin #3 on v1', { exact: true })).toBeVisible();
  await expect(page.getByText('Rahul (client) approved v2', { exact: true })).toBeVisible();
  await expect(page.getByText('2h ago', { exact: true })).toBeVisible();
  await page.getByLabel('Filter by asset').selectOption(otherAsset.id);
  await expect(page.locator('.activity-timeline li')).toHaveCount(1);
  await expect(page.getByText('Maya created asset Other asset', { exact: true })).toBeVisible();
  await page.getByLabel('Filter by asset').selectOption(asset.id);
  await expect(page.locator('.activity-timeline li')).toHaveCount(filtered.length);
  await request(`/assets/${asset.id}/share`, token, undefined, 201, 'POST');
  await expect(page.locator('.activity-timeline li')).toHaveCount(filtered.length + 1, { timeout: 10000 });
  await expect(page.locator('.activity-timeline li').first()).toContainText('Maya created a client share link');
  await page.getByRole('button', { name: 'Assets', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Homepage design', exact: false })).toBeVisible();
  console.log('PASS: real v1 upload → share → named client pins/replies → v2 upload → resolve/reopen → approval story; all event targets, ordering, idempotent writes, owner authorization, asset filter, relative time and live timeline refresh.');
} finally {
  await browser?.close();
  const users = await db.user.findMany({ where: { email: { in: emails } }, select: { id: true } });
  await db.project.deleteMany({ where: { ownerId: { in: users.map(user => user.id) } } });
  await db.user.deleteMany({ where: { email: { in: emails } } });
  await db.$disconnect();
}
