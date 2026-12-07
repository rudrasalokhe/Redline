import 'reflect-metadata';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { ConfigService } from '@nestjs/config';
import { StorageService } from '../api/dist/uploads/storage.service.js';
process.loadEnvFile('api/.env');
const dir='.local-storage/mongodb-migration';const data=JSON.parse(await readFile(`${dir}/postgres-data.json`,'utf8'),(_,v)=>v&&typeof v==='object'&&v.$bigint?BigInt(v.$bigint):v);const objects=JSON.parse(await readFile(`${dir}/objects.json`,'utf8'));
const db=new PrismaClient();const storage=new StorageService(new ConfigService(process.env));
try {
 for(const object of objects)await storage.put(object.key,await readFile(`${dir}/objects/${object.file}`),object.contentType);
 for(const model of ['user','project','projectMember','asset','uploadIntent','version','pin','comment','activityLog','shareLink','emailNotification']){
  for(const row of data[model]){
   if(model==='version'){
    if(!row.uploadKey)row.uploadKey=`legacy-${row.id}`;
    const object=objects.find(o=>o.key===row.uploadKey);if(object)row.sourceETag=object.etag;
   }
   if(model==='projectMember'&&!row.id)row.id=randomUUID();
   const where=model==='shareLink'?{token:row.token}:{id:row.id};
   await db[model].upsert({where,create:row,update:{}});
  }
  console.log(`Migrated ${model}: ${data[model].length}`);
 }
 console.log('Existing records and images migrated to MongoDB.');
}finally{await db.$disconnect();await storage.onModuleDestroy();}
