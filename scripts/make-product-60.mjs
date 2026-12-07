import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
const key = (await readFile(process.argv[process.argv.indexOf('--api-key-file') + 1], 'utf8')).trim();
const out = resolve('.local-storage/product-60');
const root = resolve('.local-storage/redline-tour');
const ffmpeg = resolve('node_modules/@ffmpeg-installer/win32-x64/ffmpeg.exe');
await mkdir(out, { recursive: true });
const scenes = [
  { id: 'welcome', video: '01-welcome.mp4', seconds: 6, text: 'Redline brings design reviews, team feedback, and client approvals into one workspace.' },
  { id: 'upload', video: '04-assets.mp4', seconds: 10, text: 'Organize your work into projects and assets. Upload an image, and Redline processes it into a preview ready for review.' },
  { id: 'feedback', video: '05-feedback.mp4', seconds: 12, text: 'Click directly on the artwork to leave a feedback pin. Reply in the same thread, resolve completed changes, and keep every discussion connected to the right detail.' },
  { id: 'compare', video: '09-compare.mp4', seconds: 10, text: 'Upload revisions without losing earlier versions. Compare two designs with the slider to see exactly what changed.' },
  { id: 'team', video: '10-team.mp4', seconds: 10, text: 'Add collaborators with editor or viewer access. Editors can contribute to the work, while viewers can review it without making changes.' },
  { id: 'approve', video: '16-approve.mp4', seconds: 12, text: 'Share a private review link with your client. They can leave feedback without an account. When they approve, Redline records the decision and locks that version.' },
];
function run(args) { const r = spawnSync(ffmpeg, args, { encoding: 'utf8', windowsHide: true }); if (r.status !== 0) throw new Error(r.stderr); }
function duration(path) { const r = spawnSync(ffmpeg, ['-i', path], { encoding: 'utf8', windowsHide: true }); const m = r.stderr.match(/Duration: (\d+):(\d+):([\d.]+)/); return +m[1] * 3600 + +m[2] * 60 + +m[3]; }
const clips = [];
for (const scene of scenes) {
  const voice = resolve(out, `${scene.id}.wav`);
  try { await readFile(voice); } catch {
    const response = await fetch('https://api.sarvam.ai/text-to-speech', { method: 'POST', signal: AbortSignal.timeout(90000), headers: { 'api-subscription-key': key, 'Content-Type': 'application/json' }, body: JSON.stringify({ text: scene.text, language_code: 'en-IN', speaker: 'shubh', model: 'bulbul:v3', pace: 0.9, temperature: 0.2, speech_sample_rate: 48000, output_audio_codec: 'wav' }) });
    if (!response.ok) throw new Error(`Speech HTTP ${response.status}; response withheld`);
    const result = await response.json();
    if (result.audios?.length !== 1) throw new Error('Expected one narration chunk');
    await writeFile(voice, Buffer.from(result.audios[0], 'base64'));
  }
  const source = resolve(root, scene.video), clip = resolve(out, `${scene.id}.mp4`);
  const visualSpeed = (duration(source) - 0.6) / scene.seconds;
  const audioSpeed = Math.max(0.8, duration(voice) / (scene.seconds - 0.6));
  // Map only the fresh narration. The recorded source audio is never included.
  run(['-v', 'error', '-y', '-ss', '0.3', '-i', source, '-i', voice,
    '-filter_complex', `[0:v]setpts=(PTS-STARTPTS)/${visualSpeed},fps=30,tpad=stop_mode=clone:stop_duration=2[v];[1:a]atempo=${audioSpeed},loudnorm=I=-16:TP=-1.5:LRA=7,aformat=channel_layouts=mono,adelay=250,apad[a]`,
    '-map', '[v]', '-map', '[a]', '-t', String(scene.seconds), '-c:v', 'libx264', '-preset', 'fast', '-crf', '19', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-ar', '48000', '-ac', '1', '-b:a', '192k', clip]);
  clips.push(clip); console.log(`Rendered ${scene.id}`);
}
const list = resolve(out, 'clips.txt');
await writeFile(list, clips.map(p => `file '${p.replaceAll('\\', '/')}'`).join('\n'));
const output = resolve('Redline-product-demo-60s.mp4');
run(['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', list, '-vf', 'fps=30', '-c:v', 'libx264', '-preset', 'fast', '-crf', '19', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-t', '60', '-movflags', '+faststart', output]);
run(['-v', 'error', '-i', output, '-f', 'null', '-']);
await writeFile('Redline-product-demo-script.txt', scenes.map(s => s.text).join('\n\n'));
console.log(`Verified ${output}: ${duration(output)} seconds`);
