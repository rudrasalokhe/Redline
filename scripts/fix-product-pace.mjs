import { resolve } from 'node:path';
import { writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
const root = resolve('.local-storage/product-60');
const ffmpeg = resolve('node_modules/@ffmpeg-installer/win32-x64/ffmpeg.exe');
function run(args) { const r = spawnSync(ffmpeg, args, { windowsHide: true, encoding: 'utf8' }); if (r.status !== 0) throw new Error(r.stderr); }
function duration(file) { const r = spawnSync(ffmpeg, ['-i', file], { windowsHide: true, encoding: 'utf8' }); const m = r.stderr.match(/Duration: (\d+):(\d+):([\d.]+)/); return +m[1] * 3600 + +m[2] * 60 + +m[3]; }
const clips = [];
for (const [id, seconds] of [['welcome', 6], ['upload', 10], ['feedback', 12], ['compare', 10], ['team', 10], ['approve', 12]]) {
  const voice = resolve(root, `${id}.wav`), clip = resolve(root, `${id}-natural.mp4`);
  // Never slow speech to fill a scene. Leave a reading pause after the narration.
  const pace = Math.max(1.08, duration(voice) / (seconds - 0.3));
  run(['-v', 'error', '-y', '-i', resolve(root, `${id}.mp4`), '-i', voice,
    '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-af', `aformat=channel_layouts=mono,atempo=${pace},loudnorm=I=-16:TP=-1.5:LRA=7,aformat=channel_layouts=mono,apad`,
    '-ac', '1', '-ar', '48000', '-c:a', 'aac', '-b:a', '128k', '-t', String(seconds), clip]);
  clips.push(clip);
}
const list = resolve(root, 'natural-clips.txt');
await writeFile(list, clips.map(p => `file '${p.replaceAll('\\', '/')}'`).join('\n'));
const output = resolve('Redline-product-demo-60s-natural.mp4');
run(['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', list, '-map', '0:v:0', '-map', '0:a:0', '-vf', 'fps=30', '-c:v', 'libx264', '-preset', 'fast', '-crf', '19', '-ac', '1', '-c:a', 'aac', '-b:a', '128k', '-t', '60', '-movflags', '+faststart', output]);
run(['-v', 'error', '-i', output, '-f', 'null', '-']);
console.log(`Verified ${output}; ${duration(output)} seconds; mono narration, no slowed speech.`);
