import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { recordWikipedia } from './golden/fixtures/wikipedia-recorder.mjs';

let dir;
afterEach(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
});

it('preserves the previous recording when an endpoint fails', async () => {
  dir = await mkdtemp(join(tmpdir(), 'wikipedia-recorder-'));
  const path = join(dir, 'wikipedia.json');
  await writeFile(path, 'previous fixture');
  const fetchResponse = async () => ({ ok: false, status: 429 });

  await expect(recordWikipedia(['Example'], path, fetchResponse))
    .rejects.toThrow('https://en.wikipedia.org/api/rest_v1/page/summary/Example');
  expect(await readFile(path, 'utf8')).toBe('previous fixture');
});

it('writes complete successful recordings', async () => {
  dir = await mkdtemp(join(tmpdir(), 'wikipedia-recorder-'));
  const path = join(dir, 'wikipedia.json');
  const json = { title: 'Example article', extract: 'Summary', content_urls: { desktop: { page: 'https://en.wikipedia.org/wiki/Example_article' } } };
  await recordWikipedia(['Example article'], path, async () => ({ ok: true, status: 200, json: async () => json }));
  expect(JSON.parse(await readFile(path, 'utf8'))).toEqual({
    'https://en.wikipedia.org/api/rest_v1/page/summary/Example_article': { ok: true, status: 200, json },
  });
});
