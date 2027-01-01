import { fileURLToPath } from 'node:url';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { loadEnv, type ConfigEnv, type UserConfigFnPromise } from 'vite';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadSnapshot } from '../snapshot';
import viteConfig, { defaultHostRoot } from '../vite.config';

vi.mock('../snapshot', () => ({ loadSnapshot: vi.fn(async () => null), snapshotPlugin: vi.fn() }));
vi.mock('vite', async importOriginal => {
  const actual = await importOriginal<typeof import('vite')>();
  return { ...actual, loadEnv: vi.fn(actual.loadEnv) };
});

const configure = (env: ConfigEnv) => (viteConfig as UserConfigFnPromise)(env);

describe('Field Guide Vite config', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  it('detects an installed template host without an environment override', () => {
    const root = join(tmpdir(), 'field-guide-host');
    expect(defaultHostRoot(join(root, '.kbx'))).toBe(root);
    expect(defaultHostRoot(join(root, 'standalone'))).toBe(join(root, 'standalone'));
  });

  it('resolves provider modules from the repository root, not the deployment URL base', async () => {
    vi.stubEnv('VITE_BASE_PATH', '/kbexplorer/field-guide/');
    vi.stubEnv('VITE_KB_HOST_ROOT', undefined);
    await configure({ command: 'build', mode: 'bundled' });

    expect(loadSnapshot).toHaveBeenCalledWith(expect.any(String), {
      required: true,
      providerRoot: resolve(fileURLToPath(new URL('../../../', import.meta.url))),
      repository: expect.any(Object),
    });
  });

  it('uses the host root for both the manifest and provider modules', async () => {
    const root = mkdtempSync(join(tmpdir(), 'field-guide-host-'));
    try {
      vi.stubEnv('VITE_KB_HOST_ROOT', root);
      vi.stubEnv('VITE_KB_LOCAL', 'true');
      await configure({ command: 'build', mode: 'production' });

      expect(loadSnapshot).toHaveBeenCalledWith(
        join(root, 'src/generated/repo-manifest.json'),
        expect.objectContaining({ required: true, providerRoot: root }),
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('falls back to the installed .kbx manifest that kbx writes for a host', async () => {
    const root = mkdtempSync(join(tmpdir(), 'field-guide-host-'));
    try {
      mkdirSync(join(root, '.kbx/src/generated'), { recursive: true });
      writeFileSync(join(root, '.kbx/src/generated/repo-manifest.json'), '{}');
      vi.stubEnv('VITE_KB_HOST_ROOT', root);
      vi.stubEnv('VITE_KB_LOCAL', 'true');
      await configure({ command: 'build', mode: 'production' });
      expect(loadSnapshot).toHaveBeenLastCalledWith(
        join(root, '.kbx/src/generated/repo-manifest.json'),
        expect.objectContaining({ required: true, providerRoot: root }),
      );

      mkdirSync(join(root, 'src/generated'), { recursive: true });
      writeFileSync(join(root, 'src/generated/repo-manifest.json'), '{}');
      await configure({ command: 'build', mode: 'production' });
      expect(loadSnapshot).toHaveBeenLastCalledWith(
        join(root, 'src/generated/repo-manifest.json'),
        expect.anything(),
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('names the snapshot repository from the same settings as live loading', async () => {
    vi.stubEnv('VITE_KB_OWNER', 'octo');
    vi.stubEnv('VITE_KB_REPO', 'host-project');
    await configure({ command: 'build', mode: 'bundled' });

    expect(loadSnapshot).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
      repository: { owner: 'octo', repo: 'host-project' },
    }));
  });

  it('does not derive a snapshot when previewing built output', async () => {
    vi.stubEnv('VITE_KB_LOCAL', 'true');
    await configure({ command: 'serve', mode: 'bundled', isPreview: true });
    await configure({ command: 'serve', mode: 'production', isPreview: true });

    expect(loadSnapshot).not.toHaveBeenCalled();
  });

  it.each(['.env.production', '.env.local'])('requires the manifest when local mode is set in %s', async file => {
    const root = mkdtempSync(join(tmpdir(), 'field-guide-env-'));
    try {
      vi.stubEnv('VITE_KB_LOCAL', undefined);
      writeFileSync(join(root, file), 'VITE_KB_LOCAL=true\n');
      const actualVite = await vi.importActual<typeof import('vite')>('vite');
      vi.mocked(loadEnv).mockImplementationOnce(mode => actualVite.loadEnv(mode, root));
      await configure({ command: 'build', mode: 'production' });

      expect(loadEnv).toHaveBeenCalledWith('production', process.cwd());
      expect(loadSnapshot).toHaveBeenCalledWith(expect.any(String), {
        required: true,
        providerRoot: resolve(fileURLToPath(new URL('../../../', import.meta.url))),
        repository: expect.any(Object),
      });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('lets process environment override env files', async () => {
    const root = mkdtempSync(join(tmpdir(), 'field-guide-env-'));
    try {
      writeFileSync(join(root, '.env.production'), 'VITE_KB_LOCAL=true\n');
      vi.stubEnv('VITE_KB_LOCAL', 'false');
      const actualVite = await vi.importActual<typeof import('vite')>('vite');
      vi.mocked(loadEnv).mockImplementationOnce(mode => actualVite.loadEnv(mode, root));
      await configure({ command: 'build', mode: 'production' });

      expect(loadSnapshot).toHaveBeenCalledWith(expect.any(String), {
        required: false,
        providerRoot: resolve(fileURLToPath(new URL('../../../', import.meta.url))),
        repository: expect.any(Object),
      });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
