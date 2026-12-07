import { mkdir, readdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import sharp from 'sharp';

const root = resolve('.local-storage/redline-tour');
const out = resolve('.local-storage/redline-pitch');
const ffmpeg = resolve('node_modules/@ffmpeg-installer/win32-x64/ffmpeg.exe');
await mkdir(out, { recursive: true });
function run(args) {
  const result = spawnSync(ffmpeg, args, { windowsHide: true, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(result.stderr);
  return result.stderr;
}
function duration(path) {
  const result = spawnSync(ffmpeg, ['-i', path], { windowsHide: true, encoding: 'utf8' });
  const m = result.stderr.match(/Duration: (\d+):(\d+):([\d.]+)/);
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}
function svg(title, subtitle, card = false) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080"><rect width="1920" height="1080" fill="#14271f"/><rect x="64" y="52" width="8" height="68" rx="4" fill="#e88d75"/><text x="96" y="80" font-family="Segoe UI, Arial" font-size="24" font-weight="700" letter-spacing="5" fill="#e88d75">REDLINE / CLIENT REVIEW WORKSPACE</text><text x="96" y="123" font-family="Segoe UI, Arial" font-size="32" fill="#f5f0e5">${card ? 'CUSTOM SOFTWARE FOR DESIGN TEAMS' : title}</text>${card ? `<text x="110" y="465" font-family="Segoe UI, Arial" font-size="76" font-weight="700" fill="#f5f0e5">${title}</text><text x="114" y="545" font-family="Segoe UI, Arial" font-size="36" fill="#c2d2c4">${subtitle}</text><rect x="114" y="628" width="112" height="6" fill="#e88d75"/>` : `<text x="960" y="1070" text-anchor="middle" font-family="Segoe UI, Arial" font-size="20" fill="#c2d2c4">${subtitle}</text>`}</svg>`;
}
const clips = [];
async function card(id, title, subtitle, seconds) {
  const png = resolve(out, `${id}.png`), mp4 = resolve(out, `${id}.mp4`);
  await sharp(Buffer.from(svg(title, subtitle, true))).png().toFile(png);
  run(['-v', 'error', '-y', '-loop', '1', '-i', png, '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', String(seconds), '-r', '30', '-c:v', 'libx264', '-preset', 'fast', '-crf', '20', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', mp4]);
  clips.push(mp4);
}
await card('intro', 'Client feedback. Finally in one place.', 'From scattered comments to a clear approval.', 2.8);
const scenes = [
  ['05-feedback.mp4', 'feedback', 'Feedback exactly where it belongs', 'Pin comments directly to the artwork. Keep the conversation in context.'],
  ['09-compare.mp4', 'compare', 'Show clients what changed', 'Compare revisions visually and track resolved feedback.'],
  ['10-team.mp4', 'team', 'Bring your team into the workflow', 'Assign Editor or Viewer access to registered collaborators.'],
  ['16-approve.mp4', 'approve', 'Turn feedback into a clear sign-off', 'Client approval records the decision and locks that version.'],
];
const files = await readdir(root);
for (const [video, id, title, subtitle] of scenes) {
  const voice = resolve(root, files.find(name => name.startsWith(`${id}-`) && name.endsWith('.wav')));
  const seconds = duration(voice) / 1.12 + 0.15;
  const background = resolve(out, `${id}.png`), clip = resolve(out, `${id}.mp4`);
  await sharp(Buffer.from(svg(title, subtitle))).png().toFile(background);
  run(['-v', 'error', '-y', '-loop', '1', '-i', background, '-ss', '0.5', '-i', resolve(root, video), '-i', voice,
    '-filter_complex', '[1:v]setpts=(PTS-STARTPTS)/1.12,scale=1600:900[v];[0:v][v]overlay=160:155:shortest=1,fps=30[video];[2:a]atempo=1.12,apad[audio]',
    '-map', '[video]', '-map', '[audio]', '-t', seconds.toFixed(3), '-c:v', 'libx264', '-preset', 'fast', '-crf', '20', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-ar', '48000', '-ac', '2', '-b:a', '192k', clip]);
  clips.push(clip); console.log(`Rendered ${id}`);
}
await card('outro', 'Need a portal like this for your business?', 'I build custom client portals and workflow tools. Let’s talk.', 4.5);
const list = resolve(out, 'clips.txt');
await writeFile(list, clips.map(path => `file '${path.replaceAll('\\', '/')}'`).join('\n'));
const output = resolve('Redline-60-second-pitch.mp4');
run(['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', list, '-vf', 'fps=30', '-c:v', 'libx264', '-preset', 'fast', '-crf', '20', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', output]);
const seconds = duration(output);
if (seconds < 45 || seconds > 60) throw new Error(`Pitch length outside target: ${seconds}`);
console.log(`Finished ${output}: ${seconds.toFixed(1)} seconds`);
