import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { recordWikipedia, recordWikipediaUrls } from './golden/fixtures/wikipedia-recorder.mjs';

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

it('adds explicitly requested summaries without discarding existing recordings', async () => {
  dir = await mkdtemp(join(tmpdir(), 'wikipedia-recorder-'));
  const path = join(dir, 'wikipedia.json');
  const original = { ok: true, status: 200, json: { title: 'Old', extract: 'old', content_urls: { desktop: { page: 'https://en.wikipedia.org/wiki/Old' } } } };
  await writeFile(path, JSON.stringify({ 'https://en.wikipedia.org/api/rest_v1/page/summary/Old': original }));
  const json = { title: 'New', extract: 'new', content_urls: { desktop: { page: 'https://en.wikipedia.org/wiki/New' } } };
  const url = 'https://en.wikipedia.org/api/rest_v1/page/summary/New';
  await recordWikipediaUrls([url], path, async () => ({ ok: true, status: 200, json: async () => json }));
  const fixture = JSON.parse(await readFile(path, 'utf8'));
  expect(fixture['https://en.wikipedia.org/api/rest_v1/page/summary/Old']).toEqual(original);
  expect(fixture[url].json).toEqual(json);
});
