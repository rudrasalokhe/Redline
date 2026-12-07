import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
const flag = process.argv.indexOf('--api-key-file');
const key = (await readFile(process.argv[flag + 1], 'utf8')).trim();
const directory = resolve('.local-storage/redline-pitch');
const out = resolve(directory, 'calm');
await mkdir(out, { recursive: true });
const ffmpeg = resolve('node_modules/@ffmpeg-installer/win32-x64/ffmpeg.exe');
const scenes = JSON.parse(await readFile('scripts/redline-tour-scenes.json', 'utf8'));
function run(args) {
  const r = spawnSync(ffmpeg, args, { encoding: 'utf8', windowsHide: true });
  if (r.status !== 0) throw new Error(r.stderr);
}
function duration(path) {
  const r = spawnSync(ffmpeg, ['-i', path], { encoding: 'utf8', windowsHide: true });
  const m = r.stderr.match(/Duration: (\d+):(\d+):([\d.]+)/);
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}
const clips = [resolve(directory, 'intro.mp4')];
for (const id of ['feedback', 'compare', 'team', 'approve']) {
  const voice = resolve(out, `${id}.wav`);
  const response = await fetch('https://api.sarvam.ai/text-to-speech', {
    method: 'POST', signal: AbortSignal.timeout(90000),
    headers: { 'api-subscription-key': key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: scenes.find(s => s.id === id).text, language_code: 'en-IN', speaker: 'shubh', model: 'bulbul:v3', pace: 1, temperature: 0.3, speech_sample_rate: 48000, output_audio_codec: 'wav' }),
  });
  if (!response.ok) throw new Error(`Sarvam returned HTTP ${response.status}; response withheld.`);
  const result = await response.json();
  if (result.audios?.length !== 1) throw new Error('Expected one audio chunk');
  await writeFile(voice, Buffer.from(result.audios[0], 'base64'));
  const video = resolve(directory, `${id}.mp4`), clip = resolve(out, `${id}.mp4`);
  const length = duration(video), speed = duration(voice) / (length - 0.25);
  run(['-v', 'error', '-y', '-i', video, '-i', voice, '-map', '0:v:0', '-map', '1:a:0', '-af', `atempo=${speed.toFixed(5)},loudnorm=I=-16:TP=-1.5:LRA=7,apad`, '-t', String(length), '-c:v', 'copy', '-c:a', 'aac', '-ar', '48000', '-ac', '2', '-b:a', '192k', clip]);
  clips.push(clip); console.log(`Replaced ${id} with Shubh conversational voice (${speed.toFixed(2)} timing adjustment)`);
}
clips.push(resolve(directory, 'outro.mp4'));
const list = resolve(out, 'clips.txt');
await writeFile(list, clips.map(path => `file '${path.replaceAll('\\', '/')}'`).join('\n'));
const output = resolve('Redline-60-second-pitch-calm.mp4');
run(['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', list, '-vf', 'fps=30', '-c:v', 'libx264', '-preset', 'fast', '-crf', '20', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', output]);
run(['-v', 'error', '-i', output, '-f', 'null', '-']);
console.log(`Verified ${output}: ${duration(output).toFixed(1)} seconds`);
