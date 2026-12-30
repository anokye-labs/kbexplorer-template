import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { readWikipediaConfig } from './golden/fixtures/wikipedia-config.mjs';

let tempDirectory;
let contentDirectory;

afterEach(async () => {
  if (tempDirectory) await rm(tempDirectory, { recursive: true, force: true });
  tempDirectory = undefined;
  contentDirectory = undefined;
});

describe('Wikipedia recorder config selection', () => {
  it('loads config.yml when config.yaml is absent', async () => {
    tempDirectory = await mkdtemp(join(tmpdir(), 'wikipedia-config-'));
    contentDirectory = tempDirectory;
    await writeFile(join(contentDirectory, 'config.yml'), 'providers:\n  - type: wikipedia\n');

    expect(readWikipediaConfig(contentDirectory)).toEqual({
      providers: [{ type: 'wikipedia' }],
    });
  });

  it('skips a directory named config.yaml and a non-directory content path', async () => {
    tempDirectory = await mkdtemp(join(tmpdir(), 'wikipedia-config-skip-'));
    contentDirectory = join(tempDirectory, 'content');
    await mkdir(join(contentDirectory, 'config.yaml'), { recursive: true });
    await writeFile(join(contentDirectory, 'config.yml'), 'title: content\n');
    await writeFile(join(tempDirectory, 'config.yaml'), 'title: root\n');

    expect(readWikipediaConfig(contentDirectory)).toEqual({ title: 'content' });

    await rm(contentDirectory, { recursive: true });
    await writeFile(contentDirectory, '');
    expect(readWikipediaConfig(contentDirectory)).toEqual({ title: 'root' });
  });

  it('falls back to the repository-root config.yaml after content configs', async () => {
    tempDirectory = await mkdtemp(join(tmpdir(), 'wikipedia-config-root-'));
    contentDirectory = join(tempDirectory, 'content');
    await mkdir(contentDirectory);
    await writeFile(join(tempDirectory, 'config.yaml'), 'providers:\n  - type: wikipedia\n');

    expect(readWikipediaConfig(contentDirectory)).toEqual({
      providers: [{ type: 'wikipedia' }],
    });
  });
});
