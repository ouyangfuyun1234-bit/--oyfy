import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const data = join(root, 'data');
const images = join(root, 'public', 'mountains.svg');
const videos = [['demo-A.mp4', 40], ['demo-B.mp4', 40], ['preview.mp4', 30]].filter(([name]) => !existsSync(join(data, name)));
if (videos.length) {
  mkdirSync(data, { recursive: true });
  const temp = mkdtempSync(join(tmpdir(), 'cloud-taichi-'));
  const png = join(temp, 'mountains.png');
  function run(command, args) {
    const result = spawnSync(command, args, { stdio: 'inherit' });
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error(`${command} 执行失败。`);
  }
  try {
    if (process.platform === 'darwin') run('sips', ['-s', 'format', 'png', images, '--out', png]);
    else run('rsvg-convert', ['-w', '960', '-h', '720', '-o', png, images]);
    for (const [name, seconds] of videos) {
      const out = join(temp, name);
      run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', png, '-vf',
        `scale=960:720,crop=960:540,zoompan=z=1.03+0.00009*on:x=iw/2-iw/zoom/2:y=ih/2-ih/zoom/2:d=960:s=960x540:fps=24${name === 'demo-B.mp4' ? ',hue=h=20:s=0.73' : ''}`,
        '-t', String(seconds), '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-preset', 'fast', '-crf', '25', '-movflags', '+faststart', out]);
      renameSync(out, join(data, name));
    }
  } finally { rmSync(temp, { recursive: true, force: true }); }
}
