import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import sharp from 'sharp';
const flag = process.argv.indexOf('--api-key-file');
const key = (await readFile(process.argv[flag + 1], 'utf8')).trim();
const root = resolve('.local-storage/redline-tour');
const out = resolve('.local-storage/client-demo');
await mkdir(out, { recursive: true });
const ffmpeg = resolve('node_modules/@ffmpeg-installer/win32-x64/ffmpeg.exe');
const scenes = [
  { id: 'intro', title: 'Your client workflow. In one place.', sub: 'REDLINE / A CUSTOM WEB APP I BUILT', text: 'Client feedback gets messy when files, comments, and approvals live in different places. I built Redline to bring that workflow together.' },
  { id: 'feedback', video: '05-feedback.mp4', title: 'Know exactly what needs changing', sub: 'PINNED FEEDBACK + THREADED REPLIES', text: 'Clients can point to the exact detail they want changed, so every conversation stays connected to the design.' },
  { id: 'compare', video: '09-compare.mp4', title: 'Make revisions easy to review', sub: 'VERSION HISTORY + VISUAL COMPARISON', text: 'Revisions stay organized, and visual comparison makes it easy to see what changed between versions.' },
  { id: 'team', video: '10-team.mp4', title: 'Give collaborators the right access', sub: 'EDITOR AND VIEWER ROLES', text: 'Your team gets the right level of access, with separate editor and viewer roles.' },
  { id: 'approve', video: '16-approve.mp4', title: 'Give clients a clear path to sign-off', sub: 'PRIVATE REVIEW LINKS + RECORDED APPROVAL', text: 'Clients review through a private link, without creating an account. Approval records their decision and locks that version.' },
  { id: 'outro', title: 'Need a workflow like this?', sub: 'CUSTOM CLIENT PORTALS / INTERNAL TOOLS / WEB APPS', text: 'I build custom client portals and workflow tools for businesses. Send me the process you want to improve, and let’s discuss what we can build.' },
];
function run(args) { const r = spawnSync(ffmpeg, args, { encoding: 'utf8', windowsHide: true }); if (r.status !== 0) throw new Error(r.stderr); }
function duration(path) { const r = spawnSync(ffmpeg, ['-i', path], { encoding: 'utf8', windowsHide: true }); const m = r.stderr.match(/Duration: (\d+):(\d+):([\d.]+)/); return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]); }
function escape(s) { return s.replaceAll('&', '&amp;').replaceAll('<', '&lt;'); }
function lines(text, max = 100) { const result = []; for (const word of text.split(' ')) { if (!result.length || result.at(-1).length + word.length > max) result.push(word); else result[result.length - 1] += ` ${word}`; } return result; }
const clips = [];
for (const scene of scenes) {
  const audio = resolve(out, `${scene.id}.wav`);
  try { await readFile(audio); } catch {
    const r = await fetch('https://api.sarvam.ai/text-to-speech', { method: 'POST', signal: AbortSignal.timeout(90000), headers: { 'api-subscription-key': key, 'Content-Type': 'application/json' }, body: JSON.stringify({ text: scene.text, language_code: 'en-IN', speaker: 'shubh', model: 'bulbul:v3', pace: 1, temperature: 0.3, speech_sample_rate: 48000, output_audio_codec: 'wav' }) });
    if (!r.ok) throw new Error(`Speech HTTP ${r.status}; response withheld`);
    const result = await r.json();
    if (result.audios?.length !== 1) throw new Error('Expected one speech chunk');
    await writeFile(audio, Buffer.from(result.audios[0], 'base64'));
  }
  scene.seconds = duration(audio) + 0.55;
}
// Leave time to understand the UI rather than rushing the portfolio pitch.
const total = scenes.reduce((sum, s) => sum + s.seconds, 0);
const tempo = Math.max(0.75, total / 54);
for (const scene of scenes) {
  const seconds = scene.seconds / tempo;
  const card = !scene.video;
  const caption = lines(scene.text, card ? 85 : 110);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080"><rect width="1920" height="1080" fill="#14271f"/><rect x="72" y="47" width="7" height="70" rx="3" fill="#e88d75"/><text x="102" y="75" font-family="Segoe UI, Arial" font-size="24" letter-spacing="4" fill="#e88d75">REDLINE / PORTFOLIO DEMO</text><text x="102" y="119" font-family="Segoe UI, Arial" font-size="34" fill="#f5f0e5">${escape(card ? scene.sub : scene.title)}</text>${card ? `<text x="105" y="425" font-family="Segoe UI, Arial" font-size="78" font-weight="700" fill="#f5f0e5">${escape(scene.title)}</text><rect x="110" y="470" width="110" height="6" fill="#e88d75"/>` : ''}${caption.map((line, i) => `<text x="${card ? 110 : 960}" y="${(card ? 565 : 1005) + i * 31}" text-anchor="${card ? 'start' : 'middle'}" font-family="Segoe UI, Arial" font-size="${card ? 30 : 25}" fill="#d9e2d8">${escape(line)}</text>`).join('')}${card ? '<text x="110" y="950" font-family="Segoe UI, Arial" font-size="23" fill="#a4b8a8">Working application • Demonstration data</text>' : ''}</svg>`;
  const png = resolve(out, `${scene.id}.png`), mp4 = resolve(out, `${scene.id}.mp4`);
  await sharp(Buffer.from(svg)).png().toFile(png);
  const inputs = ['-loop', '1', '-i', png];
  if (!card) inputs.push('-ss', '1', '-i', resolve(root, scene.video));
  inputs.push('-i', resolve(out, `${scene.id}.wav`));
  const filter = card ? `[0:v]fps=30[v];[1:a]atempo=${tempo},loudnorm=I=-16:TP=-1.5:LRA=7,adelay=150,apad[a]` : `[1:v]setpts=PTS-STARTPTS,scale=1472:828,tpad=stop_mode=clone:stop_duration=30[ui];[0:v][ui]overlay=224:145,fps=30[v];[2:a]atempo=${tempo},loudnorm=I=-16:TP=-1.5:LRA=7,adelay=150,apad[a]`;
  run(['-v', 'error', '-y', ...inputs, '-filter_complex', filter, '-map', '[v]', '-map', '[a]', '-t', String(seconds), '-c:v', 'libx264', '-preset', 'fast', '-crf', '20', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-ar', '48000', '-ac', '2', '-b:a', '192k', mp4]);
  clips.push(mp4); console.log(`Rendered ${scene.id}: ${seconds.toFixed(1)}s`);
}
const list = resolve(out, 'clips.txt');
await writeFile(list, clips.map(p => `file '${p.replaceAll('\\', '/')}'`).join('\n'));
const output = resolve('Redline-client-portfolio-demo.mp4');
run(['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', list, '-vf', 'fps=30', '-c:v', 'libx264', '-preset', 'fast', '-crf', '20', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', output]);
run(['-v', 'error', '-i', output, '-f', 'null', '-']);
await writeFile('Redline-client-demo-script.txt', scenes.map(s => `${s.title}\n${s.text}`).join('\n\n'));
console.log(`Verified: ${output}; ${duration(output).toFixed(1)}s`);
