/**
 * v1.4 production build wrapper.
 *
 * On this Windows host esbuild's post-bundle temp file cleanup can fail with
 * "Access is denied" when the file lives in the shared OS temp directory
 * (antivirus / sandbox holds a transient handle). Running Vite with TEMP/TMP
 * pointed at a workspace-local scratch directory keeps esbuild's temp files on
 * the same volume and avoids that environment race. The scratch directory is
 * removed when the build exits, so `npm run build` stays self-contained.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tempDir = resolve(root, '.build-tmp');
mkdirSync(tempDir, { recursive: true });

const viteBin = resolve(root, 'node_modules', 'vite', 'bin', 'vite.js');
const child = spawn(process.execPath, [viteBin, 'build', ...process.argv.slice(2)], {
  cwd: root,
  stdio: 'inherit',
  env: {
    ...process.env,
    TEMP: tempDir,
    TMP: tempDir,
    TMPDIR: tempDir,
  },
});

const cleanup = () => {
  try {
    rmSync(tempDir, { recursive: true, force: true });
  } catch {
    // Best-effort cleanup only; a locked scratch file must never mask a build result.
  }
};

child.on('error', (error) => {
  console.error('[build] failed to launch Vite:', error);
  cleanup();
  process.exit(1);
});

child.on('exit', (code, signal) => {
  cleanup();
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 1);
});
