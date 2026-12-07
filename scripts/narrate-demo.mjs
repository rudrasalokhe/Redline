import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
const keyFlag = process.argv.indexOf('--api-key-file');
const reuse = process.argv.includes('--reuse-audio');
const key = keyFlag >= 0 ? (await readFile(process.argv[keyFlag + 1], 'utf8')).trim() : process.env.SARVAM_API_KEY;
if (!key && !reuse) throw new Error('Provide SARVAM_API_KEY or --api-key-file <private-file>.');
const language = process.env.SARVAM_LANGUAGE_CODE ?? 'en-IN';
const speaker = process.env.SARVAM_SPEAKER ?? 'ashwin_en_sports';
const model = process.env.SARVAM_TTS_MODEL ?? 'bulbul:v4-flash';
const ffmpeg = process.env.FFMPEG_PATH ?? resolve('node_modules/@ffmpeg-installer/win32-x64/ffmpeg.exe');
const directory = resolve('.local-storage/demo-voiceover');
await mkdir(directory, { recursive: true });
const segments = JSON.parse(await readFile('scripts/demo-narration.json', 'utf8'));
function run(args) {
  const result = spawnSync(ffmpeg, args, { windowsHide: true, encoding: 'utf8' });
  if (result.error) throw new Error(result.error.message);
  return result;
}
function duration(path) {
  const result = run(['-hide_banner', '-i', path]);
  const match = result.stderr.match(/Duration: (\d+):(\d+):([\d.]+)/);
  if (!match) throw new Error('Could not inspect audio duration');
  return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
}
const inputs = [], filters = [];
for (const [index, segment] of segments.entries()) {
  const path = resolve(directory, `segment-${index + 1}.wav`);
  if (!reuse) {
  const response = await fetch('https://api.sarvam.ai/text-to-speech', {
    method: 'POST', signal: AbortSignal.timeout(90000), headers: { 'api-subscription-key': key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: segment.text, language_code: language, speaker, model, pace: 1, speech_sample_rate: 48000, output_audio_codec: 'wav', temperature: 0.4 }),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(`Sarvam HTTP ${response.status}: ${body.error?.code ?? 'request failed'}. Key and response details withheld.`);
  }
  const result = await response.json();
  if (!Array.isArray(result.audios) || !result.audios.length) throw new Error('Sarvam returned no audio');
  if (result.audios.length !== 1) throw new Error('Expected one audio chunk for this short narration segment');
  await writeFile(path, Buffer.from(result.audios[0], 'base64'));
  }
  const seconds = duration(path);
  const available = segment.end - segment.start - 0.2;
  const speed = Math.max(1, seconds / available);
  if (speed > 1.4) throw new Error(`Segment ${index + 1} is too long for its scene. Shorten the text before retrying.`);
  inputs.push('-i', path);
  filters.push(`[${index}:a]atempo=${speed.toFixed(5)},afade=t=in:d=0.025,adelay=${Math.round(segment.start * 1000)}|${Math.round(segment.start * 1000)}[a${index}]`);
  console.log(`Narration ${index + 1}/${segments.length}: ${seconds.toFixed(2)} seconds, aligned at ${segment.start}s.`);
}
const audio = resolve('demo-voiceover.wav');
filters.push(`${segments.map((_, index) => `[a${index}]`).join('')}amix=inputs=${segments.length},loudnorm=I=-16:TP=-1.5:LRA=11,apad,atrim=duration=50.367[out]`);
const mix = run(['-y', ...inputs, '-filter_complex', filters.join(';'), '-map', '[out]', '-ar', '48000', audio]);
if (mix.status !== 0) throw new Error(mix.stderr);
const output = resolve('demo-with-audio.mp4');
const mux = run(['-y', '-i', resolve('demo.mp4'), '-i', audio, '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', output]);
if (mux.status !== 0) throw new Error(mux.stderr);
await writeFile('demo-voiceover.txt', segments.map(segment => `${segment.start.toFixed(1)}s: ${segment.text}`).join('\n\n') + '\n');
console.log(`Saved English narration (${speaker}, ${model}): ${output}`);
