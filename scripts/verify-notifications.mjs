import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
const require = createRequire(import.meta.url);
const { SharingService } = require('../api/dist/sharing/sharing.service.js');
const { EmailWorker } = require('../api/dist/notifications/email.worker.js');
const { EmailDelivery, EmailDeliveryError } = require('../api/dist/notifications/email-delivery.service.js');
process.loadEnvFile('api/.env');
const db = new PrismaClient();
const originalFetch = globalThis.fetch;
const settings = { WEB_ORIGIN: 'http://localhost:3100' };
const config = { get: key => settings[key], getOrThrow: key => { assert.ok(settings[key]); return settings[key]; } };
const delivery = new EmailDelivery(config);
const worker = new EmailWorker(db, delivery);
let user;
try {
  user = await db.user.create({ data: { email: `notification-${randomUUID()}@example.com`, name: 'Designer' } });
  const project = await db.project.create({ data: { ownerId: user.id, name: 'Email tests' } });
  const asset = await db.asset.create({ data: { projectId: project.id, name: '<img src=x onerror=alert(1)> & design' } });
  const version = await db.version.create({ data: { assetId: asset.id, uploadedById: user.id, number: 1, status: 'READY' } });
  const token = randomUUID().replaceAll('-', '') + '0123456789abcdef';
  await db.shareLink.create({ data: { token, assetId: asset.id, createdById: user.id, expiresAt: new Date(Date.now() + 60000) } });
  const sharing = new SharingService(db, {}, config);
  await sharing.approve(token, { versionId: version.id, clientName: 'Taylor <client>' });
  await sharing.approve(token, { versionId: version.id, clientName: 'Retry' });
  let email = await db.emailNotification.findUniqueOrThrow({ where: { versionId: version.id } });
  assert.equal(await db.emailNotification.count({ where: { versionId: version.id } }), 1);
  assert.equal(email.recipient, user.email);
  assert.ok(email.bodyText.includes('Taylor <client> approved version 1'));
  assert.ok(email.bodyHtml.includes('Taylor &lt;client&gt;'));
  assert.ok(!email.bodyHtml.includes('<img'));
  assert.ok(email.bodyText.includes(`/projects/${project.id}/assets/${asset.id}`));
  assert.ok(!email.bodyText.includes(token));
  const due = async () => db.emailNotification.update({ where: { id: email.id }, data: { nextAttemptAt: new Date(0), createdAt: new Date(0) } });
  await due();
  globalThis.fetch = () => { throw new Error('Console fallback must not contact Resend'); };
  await worker.processNext();
  email = await db.emailNotification.findUniqueOrThrow({ where: { id: email.id } });
  assert.equal(email.status, 'PENDING'); assert.equal(email.attempts, 0); assert.ok(email.consoleLoggedAt); assert.equal(email.sentAt, null);
  settings.RESEND_API_KEY = 'test-key-not-real'; settings.EMAIL_FROM = 'Image Review <review@example.com>';
  const calls = [];
  globalThis.fetch = async (url, options) => { calls.push({ url, options }); return new Response('{}', { status: 503 }); };
  await due(); await worker.processNext();
  email = await db.emailNotification.findUniqueOrThrow({ where: { id: email.id } });
  assert.equal(email.status, 'PENDING'); assert.equal(email.attempts, 1); assert.ok(email.nextAttemptAt > new Date());
  assert.equal(email.lastError, 'Resend returned HTTP 503.');
  // A new worker instance resumes the same durable record after a restart.
  const restarted = new EmailWorker(db, new EmailDelivery(config));
  globalThis.fetch = async (url, options) => { calls.push({ url, options }); return Response.json({ id: 'provider-test-id' }); };
  await due(); await restarted.processNext();
  email = await db.emailNotification.findUniqueOrThrow({ where: { id: email.id } });
  assert.equal(email.status, 'SENT'); assert.equal(email.attempts, 2); assert.ok(email.sentAt); assert.equal(email.providerMessageId, 'provider-test-id');
  assert.equal(calls[0].options.headers['Idempotency-Key'], calls[1].options.headers['Idempotency-Key']);
  assert.equal(calls[1].url, 'https://api.resend.com/emails');
  assert.deepEqual(JSON.parse(calls[1].options.body).to, [user.email]);
  await restarted.processNext(); assert.equal(calls.length, 2);
  for (const [status, retryable] of [[401, false], [422, false], [429, true], [500, true]]) {
    globalThis.fetch = async () => new Response('private provider details', { status });
    await assert.rejects(() => delivery.send(email), error => error instanceof EmailDeliveryError && error.retryable === retryable && !error.message.includes('private'));
  }
  globalThis.fetch = async () => { throw new Error('secret transport details'); };
  await assert.rejects(() => delivery.send(email), error => error.retryable && !error.message.includes('secret'));
  // Permanent provider errors are retained for manual retry rather than looped forever.
  await db.emailNotification.update({ where: { id: email.id }, data: { status: 'PENDING', nextAttemptAt: new Date(0) } });
  globalThis.fetch = async () => new Response('{}', { status: 401 });
  await worker.processNext();
  assert.equal((await db.emailNotification.findUniqueOrThrow({ where: { id: email.id } })).status, 'FAILED');
  console.log('PASS: transactional approval outbox, one email per version, safe content, console fallback, retry/backoff, worker restart, stable Resend idempotency, sent state and sanitized permanent/transient failures. No real email sent.');
} finally {
  globalThis.fetch = originalFetch;
  if (user) { await db.project.deleteMany({ where: { ownerId: user.id } }); await db.user.delete({ where: { id: user.id } }); }
  await db.$disconnect();
}
