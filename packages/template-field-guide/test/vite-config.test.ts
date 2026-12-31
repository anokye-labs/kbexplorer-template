import { fileURLToPath } from 'node:url';
import type { ConfigEnv, UserConfigFnPromise } from 'vite';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadSnapshot } from '../snapshot';
import viteConfig from '../vite.config';

vi.mock('../snapshot', () => ({ loadSnapshot: vi.fn(async () => null), snapshotPlugin: vi.fn() }));

const configure = (env: ConfigEnv) => (viteConfig as UserConfigFnPromise)(env);

describe('Field Guide Vite config', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  it('resolves provider modules from the repository root, not the deployment URL base', async () => {
    vi.stubEnv('VITE_BASE_PATH', '/kbexplorer/field-guide/');
    await configure({ command: 'build', mode: 'bundled' });

    expect(loadSnapshot).toHaveBeenCalledWith(expect.any(String), {
      required: true,
      providerRoot: fileURLToPath(new URL('../../../', import.meta.url)),
    });
  });

  it('does not derive a snapshot when previewing built output', async () => {
    vi.stubEnv('VITE_KB_LOCAL', 'true');
    await configure({ command: 'serve', mode: 'bundled', isPreview: true });
    await configure({ command: 'serve', mode: 'production', isPreview: true });

    expect(loadSnapshot).not.toHaveBeenCalled();
  });
});
