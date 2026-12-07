import { readFile, writeFile } from 'node:fs/promises';
import { CreateBucketCommand, HeadBucketCommand, PutBucketCorsCommand, PutBucketLifecycleConfigurationCommand, S3Client } from '@aws-sdk/client-s3';
process.loadEnvFile('api/.env');
const args = process.argv.slice(2);
async function fromFile(flag, env) {
  const index = args.indexOf(flag);
  return index >= 0 ? (await readFile(args[index + 1], 'utf8')).trim() : process.env[env];
}
const accountId = await fromFile('--account-id-file', 'CLOUDFLARE_ACCOUNT_ID');
const accessKeyId = await fromFile('--access-key-file', 'R2_ACCESS_KEY_ID');
const secretAccessKey = await fromFile('--secret-key-file', 'R2_SECRET_ACCESS_KEY');
const bucket = process.env.R2_BUCKET || 'image-review';
const endpoint = accountId ? `https://${accountId}.r2.cloudflarestorage.com` : process.env.R2_ENDPOINT;
if (!endpoint || !accessKeyId || !secretAccessKey) throw new Error('Provide Cloudflare account ID and R2 Admin Read & Write keys through private files or api/.env.');
const client = new S3Client({ endpoint, region: 'auto', forcePathStyle: true, credentials: { accessKeyId, secretAccessKey } });
try {
  try { await client.send(new HeadBucketCommand({ Bucket: bucket })); }
  catch (error) {
    if (error.$metadata?.httpStatusCode !== 404) throw error;
    await client.send(new CreateBucketCommand({ Bucket: bucket }));
  }
  const origins = [...new Set(['http://localhost:3000', 'http://localhost:3100', process.env.WEB_ORIGIN].filter(Boolean))];
  await client.send(new PutBucketCorsCommand({ Bucket: bucket, CORSConfiguration: { CORSRules: [{ AllowedOrigins: origins, AllowedMethods: ['PUT', 'GET', 'HEAD'], AllowedHeaders: ['*'], ExposeHeaders: ['ETag'], MaxAgeSeconds: 3600 }] } }));
  // Temporary uploads are copied to immutable originals by the worker.
  await client.send(new PutBucketLifecycleConfigurationCommand({ Bucket: bucket, LifecycleConfiguration: { Rules: [{ ID: 'expire-staging-uploads', Status: 'Enabled', Filter: { Prefix: 'uploads/' }, Expiration: { Days: 1 } }] } }));
  let env = await readFile('api/.env', 'utf8');
  for (const [name, value] of Object.entries({ R2_ENDPOINT: endpoint, R2_BUCKET: bucket, R2_ACCESS_KEY_ID: accessKeyId, R2_SECRET_ACCESS_KEY: secretAccessKey })) {
    const line = `${name}=${JSON.stringify(value)}`;
    const pattern = new RegExp(`^${name}=.*$`, 'm');
    env = pattern.test(env) ? env.replace(pattern, () => line) : `${env.trimEnd()}\n${line}\n`;
  }
  await writeFile('api/.env', env);
  console.log(`R2 bucket ${bucket} is private, localhost CORS is configured, staging expiry is set, and credentials were saved to ignored api/.env.`);
} catch (error) {
  console.error(`R2 setup failed: ${error.name ?? 'Error'} (HTTP ${error.$metadata?.httpStatusCode ?? 'unknown'}). Credentials were not printed.`);
  process.exitCode = 1;
} finally { client.destroy(); }
