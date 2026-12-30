import { execFileSync } from 'node:child_process';

/** Stop a `vite preview` child without masking the error that led here. */
export function stopPreview(proc, { platform = process.platform, run = execFileSync } = {}) {
  if (proc.exitCode !== null) return;
  if (platform === 'win32' && proc.pid) {
    try {
      // The shell wrapper has children, so kill the whole tree.
      run('taskkill', ['/F', '/T', '/PID', String(proc.pid)], { stdio: 'ignore' });
      return;
    } catch {
      // The process can exit between the exitCode check and taskkill.
    }
  }
  proc.kill();
}
