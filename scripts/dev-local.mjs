import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
process.loadEnvFile('api/.env');
const children = []; let stopping = false;
const env = { ...process.env, API_PUBLIC_URL: 'http://localhost:3002', WEB_ORIGIN: 'http://localhost:3100', PORT: '3002' };
function stop(code = 0) { if(stopping)return; stopping=true;for(const child of children)child.kill();process.exitCode=code; }
for(const [file,args,cwd] of [
 [resolve('api/dist/main.js'),[],resolve('api')],
 [resolve('api/dist/worker.js'),[],resolve('api')],
 [resolve('node_modules/next/dist/bin/next'),['start','-p','3100'],resolve('web')],
]){
 const child=spawn(process.execPath,[file,...args],{cwd,env,windowsHide:true,stdio:'inherit'});children.push(child);
 child.on('error',()=>{console.error('Could not start a Redline process.');stop(1)});
 child.on('exit',code=>{if(!stopping)stop(code||1)});
}
process.on('SIGINT',()=>stop());process.on('SIGTERM',()=>stop());
console.log('Redline: http://localhost:3100. API and separate worker use MongoDB, including GridFS image storage.');
