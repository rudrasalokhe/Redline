import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium, expect } from '@playwright/test';
import { PrismaClient } from '@prisma/client';
import sharp from 'sharp';
process.loadEnvFile('api/.env');
const db = new PrismaClient();
const emails = [`sharing-${randomUUID()}@example.com`, `sharing-other-${randomUUID()}@example.com`];
let browser;
async function request(path, token, body, status = body ? 201 : 200, method = body ? 'POST' : 'GET') {
  const result = await fetch(`http://localhost:3002${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  assert.equal(result.status, status, `${path}: ${await result.clone().text()}`);
  return result.json();
}
try {
  const user = await request('/auth/register', null, { email: emails[0], name: 'Designer', password: 'Review-test-123!' });
  const outsider = await request('/auth/register', null, { email: emails[1], name: 'Other designer', password: 'Review-test-123!' });
  const token = user.access_token;
  const project = await request('/projects', token, { name: 'Client review test' });
  const asset = await request(`/projects/${project.id}/assets`, token, { name: 'Client review image' });
  const otherAsset = await request(`/projects/${project.id}/assets`, token, { name: 'Private other image' });
  const png = await sharp({ create: { width: 600, height: 400, channels: 3, background: '#71977e' } }).png().toBuffer();
  const imageUrl = `data:image/png;base64,${png.toString('base64')}`;
  const version = await db.version.create({ data: { assetId: asset.id, uploadedById: user.user.id, number: 1, status: 'READY', imageUrl } });
  const otherVersion = await db.version.create({ data: { assetId: otherAsset.id, uploadedById: user.user.id, number: 1, status: 'READY', imageUrl } });
  const otherPin = await request(`/versions/${otherVersion.id}/pins`, token, { x: 10, y: 10, body: 'Private' });
  await request(`/assets/${asset.id}/share`, null, undefined, 401, 'POST');
  await request(`/assets/${asset.id}/share`, outsider.access_token, undefined, 404, 'POST');
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const ownerContext = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] });
  await ownerContext.addInitScript(value => localStorage.setItem('image-review-token', value), token);
  const owner = await ownerContext.newPage();
  await owner.goto(`http://localhost:3100/projects/${project.id}/assets/${asset.id}`);
  await owner.getByRole('button', { name: 'Share with client', exact: true }).click();
  const link = owner.getByLabel('Client review link', { exact: true });
  await expect(link).toBeVisible();
  const url = await link.inputValue();
  assert.equal(await owner.evaluate(() => navigator.clipboard.readText()), url);
  const shareToken = new URL(url).pathname.split('/').pop();
  assert.match(shareToken, /^[a-f0-9]{48}$/);
  const share = await db.shareLink.findUniqueOrThrow({ where: { token: shareToken } });
  assert.ok(Math.abs(share.expiresAt.getTime() - Date.now() - 7 * 86400000) < 30000);
  const reviewPath = `/review/${shareToken}`;
  const publicData = await request(reviewPath);
  assert.equal(publicData.versions.length, 1);
  assert.ok(!JSON.stringify(publicData).includes(user.user.email));
  assert.ok(!JSON.stringify(publicData).includes('passwordHash'));
  await request(`${reviewPath}/pins`, null, { versionId: otherVersion.id, clientName: 'Client', x: 10, y: 10, body: 'Wrong asset' }, 404);
  await request(`${reviewPath}/comments`, null, { pinId: otherPin.id, clientName: 'Client', body: 'Wrong pin' }, 404);
  await request(`${reviewPath}/approve`, null, { versionId: otherVersion.id, clientName: 'Client' }, 404);
  await request(`${reviewPath}/pins`, null, { versionId: version.id, x: 10, y: 10, body: 'No identity' }, 400);
  await request(`${reviewPath}/approve`, null, { versionId: version.id, clientName: '   ' }, 400);
  // A fresh context has no designer JWT or local storage, like an incognito window.
  const clientContext = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
  const client = await clientContext.newPage();
  await client.goto(url);
  assert.equal(await client.evaluate(() => localStorage.getItem('image-review-token')), null);
  await client.getByLabel('Your name', { exact: true }).fill('Taylor Client');
  await client.getByRole('button', { name: 'Start review' }).click();
  await expect(client.getByRole('button', { name: 'Add pin at center' })).toBeEnabled();
  await client.getByTestId('image-wrapper').click({ position: { x: 100, y: 90 } });
  await client.getByRole('textbox', { name: 'Comment', exact: true }).fill('Client pin from incognito');
  await client.getByRole('button', { name: 'Post comment' }).click();
  await expect(client.locator('.image-pin')).toHaveCount(1);
  await client.getByRole('button', { name: 'Pin 1', exact: true }).click();
  await client.getByRole('textbox', { name: 'Reply', exact: true }).fill('Client follow-up');
  await client.getByRole('button', { name: 'Add reply' }).click();
  await expect(client.getByText('Client follow-up', { exact: true })).toBeVisible();
  await expect(owner.getByText('Client pin from incognito', { exact: true }).first()).toBeVisible({ timeout: 10000 });
  await owner.getByRole('button', { name: 'Pin 1', exact: true }).click();
  await expect(owner.getByText('Taylor Client', { exact: true }).first()).toBeVisible();
  await client.reload();
  await expect(client.getByText('Reviewing as Taylor Client', { exact: false })).toBeVisible();
  await client.getByRole('button', { name: 'Approve this version' }).click();
  await expect(client.getByText('Approved by Taylor Client', { exact: false })).toBeVisible();
  await expect(client.getByRole('button', { name: 'Add pin at center' })).toBeDisabled();
  await expect(owner.getByText('Approved · This version is locked', { exact: true })).toBeVisible({ timeout: 10000 });
  await expect(owner.getByRole('button', { name: 'Add pin at center' })).toBeDisabled();
  await expect(owner.getByRole('button', { name: 'Add reply', exact: true })).toBeDisabled();
  const pin = await db.pin.findFirstOrThrow({ where: { versionId: version.id } });
  await request(`${reviewPath}/pins`, null, { versionId: version.id, clientName: 'Client', x: 10, y: 10, body: 'Locked' }, 409);
  await request(`${reviewPath}/comments`, null, { pinId: pin.id, clientName: 'Client', body: 'Locked' }, 409);
  await request(`/versions/${version.id}/pins`, token, { x: 10, y: 10, body: 'Designer locked' }, 409);
  await request(`/pins/${pin.id}/comments`, token, { body: 'Designer locked' }, 409);
  await request(`/pins/${pin.id}`, token, { resolved: true }, 409, 'PATCH');
  await Promise.all([request(`${reviewPath}/approve`, null, { versionId: version.id, clientName: 'Retry' }), request(`${reviewPath}/approve`, null, { versionId: version.id, clientName: 'Retry' })]);
  const approved = await db.version.findUniqueOrThrow({ where: { id: version.id } });
  assert.equal(approved.status, 'APPROVED'); assert.equal(approved.approvedByName, 'Taylor Client'); assert.ok(approved.lockedAt);
  const logs = await db.activityLog.findMany({ where: { projectId: project.id, clientName: { not: null } } });
  assert.deepEqual(logs.map(log => log.type).sort(), ['COMMENT_CREATED', 'PIN_CREATED', 'VERSION_APPROVED'].sort());
  assert.ok(logs.every(log => log.clientName === 'Taylor Client' && log.actorId === null));
  assert.equal(await db.comment.count({ where: { pinId: pin.id, clientName: 'Taylor Client', OR: [{ authorId: null }, { authorId: { isSet: false } }] } }), 2);
  // Hold an approval transaction open while both writer types try to add replies.
  // After commit, they must read the locked state rather than their earlier snapshot.
  const otherShare = await request(`/assets/${otherAsset.id}/share`, token, undefined, 201, 'POST');
  let pendingWrites;
  await db.$transaction(async tx => {
    await tx.version.update({ where: { id: otherVersion.id }, data: { writeRevision: { increment: 1 } } });
    pendingWrites = Promise.all([
      request(`/pins/${otherPin.id}/comments`, token, { body: 'Race with approval' }, 409),
      request(`/review/${otherShare.token}/comments`, null, { pinId: otherPin.id, body: 'Race with approval', clientName: 'Racing client' }, 409),
    ]);
    await delay(300);
    await tx.version.update({ where: { id: otherVersion.id }, data: { status: 'APPROVED', approvedByName: 'Fixture approver', approvedAt: new Date(), lockedAt: new Date() } });
  });
  await pendingWrites;
  assert.equal(await db.comment.count({ where: { pinId: otherPin.id } }), 1);
  await db.shareLink.update({ where: { token: shareToken }, data: { expiresAt: new Date(Date.now() - 1000) } });
  await request(reviewPath, null, undefined, 404);
  for (const [suffix, body] of [ ['/pins', { versionId: version.id, x: 10, y: 10, body: 'Expired', clientName: 'Client' }], ['/comments', { pinId: pin.id, body: 'Expired', clientName: 'Client' }], ['/approve', { versionId: version.id, clientName: 'Client' }] ]) await request(reviewPath + suffix, null, body, 404);
  await request('/review/missing', null, undefined, 404);
  await request('/review', null, undefined, 404);
  await client.reload();
  await expect(client.getByRole('heading', { name: 'Review unavailable' })).toBeVisible();
  console.log('PASS: copied 7-day token link, clean incognito client name/pin/reply/approval, designer live update and attribution, backend locks and approval races for clients/designers, approval idempotency, audit logs, expiry, cross-asset isolation and validation.');
} finally {
  await browser?.close();
  const users = await db.user.findMany({ where: { email: { in: emails } }, select: { id: true } });
  await db.project.deleteMany({ where: { ownerId: { in: users.map(user => user.id) } } });
  await db.user.deleteMany({ where: { email: { in: emails } } });
  await db.$disconnect();
}
