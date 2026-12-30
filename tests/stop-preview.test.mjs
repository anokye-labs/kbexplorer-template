import { describe, expect, it, vi } from 'vitest';
import { stopPreview } from '../scripts/stop-preview.mjs';

describe('stopPreview', () => {
  it('falls back to kill when taskkill fails instead of throwing', () => {
    const proc = { pid: 42, exitCode: null, kill: vi.fn() };
    const run = () => { throw new Error('process not found'); };

    expect(() => stopPreview(proc, { platform: 'win32', run })).not.toThrow();
    expect(proc.kill).toHaveBeenCalled();
  });
});
