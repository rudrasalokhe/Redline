import { PrismaClient } from '@prisma/client';
process.loadEnvFile('api/.env');
const db = new PrismaClient();
try {
  const [command = 'list', id] = process.argv.slice(2);
  if (command === 'retry') {
    if (!id || !/^[a-f0-9-]{36}$/i.test(id)) throw new Error('Use: npm run notifications -- retry <notification-uuid>');
    const result = await db.emailNotification.updateMany({ where: { id, status: 'FAILED' }, data: { status: 'PENDING', attempts: 0, lastError: null, nextAttemptAt: new Date() } });
    console.log(result.count ? 'Notification queued for retry.' : 'No failed notification found with that ID.');
  } else if (command === 'list') {
    console.table(await db.emailNotification.findMany({ orderBy: { createdAt: 'desc' }, take: 50, select: { id: true, status: true, attempts: true, createdAt: true, nextAttemptAt: true, sentAt: true, lastError: true } }));
  } else throw new Error('Use: npm run notifications -- list | retry <notification-uuid>');
} finally { await db.$disconnect(); }
