import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(__dirname, '..');
// Read on GitHub, where a link must be a real path. Pages in `content/` may
// link by node id instead.
const pages = [
  'README.md',
  ...readdirSync(join(root, 'docs')).filter(name => name.endsWith('.md')).map(name => `docs/${name}`),
];

const REPO = 'https://github.com/anokye-labs/kbexplorer-template/blob/main/';
const DEMO = 'https://anokye-labs.github.io/kbexplorer-template/#/node/';
const contentIds = new Set(readdirSync(join(root, 'content'))
  .filter(name => name.endsWith('.md'))
  .map(name => /^id:\s*"?([^"\r\n]+)"?/m.exec(readFileSync(join(root, 'content', name), 'utf8'))?.[1]));

/** Every link target outside code. */
function targetsOf(markdown: string): string[] {
  const prose = markdown.replace(/^(```|~~~)[\s\S]*?^\1/gm, '').replace(/`[^`\n]*`(?!\])/g, '');
  return [...prose.matchAll(/\]\(\s*<?([^)\s>]+)/g)].map(match => match[1]);
}

/** Link targets outside code, without their anchors. */
function relativeTargets(markdown: string): string[] {
  return targetsOf(markdown)
    .filter(target => !/^(?:[a-z][a-z0-9+.-]*:|#)/i.test(target))
    .map(target => decodeURIComponent(target.split('#')[0]));
}

describe('links in documentation people read on GitHub', () => {
  it.each(pages)('%s links to files that exist', page => {
    const targets = relativeTargets(readFileSync(join(root, page), 'utf8'));
    const missing = targets.filter(target => !existsSync(join(root, dirname(page), target)));
    expect(missing).toEqual([]);
  });

  // The app shows these two pages as well, where a relative path leads nowhere.
  it.each(['README.md', 'content/handbook.md'])('%s has full links that name real files and pages', page => {
    const targets = targetsOf(readFileSync(join(root, page), 'utf8')).filter(target => !target.startsWith('#'));
    const missing = targets.filter(target => {
      if (target.startsWith(REPO)) return !existsSync(join(root, target.slice(REPO.length)));
      if (target.startsWith(DEMO)) return !contentIds.has(target.slice(DEMO.length));
      if (/^https?:/.test(target)) return false;
      return page === 'README.md' ? !target.startsWith('review/') : !contentIds.has(target);
    });
    expect(missing).toEqual([]);
  });

  it('notices node ids and moved files, and skips code and web links', () => {
    expect(relativeTargets('[a](hud) [b](x.md#y) `[c](d)` [`e`](f) [g](https://h) [i](#j)\n```\n[k](l)\n```'))
      .toEqual(['hud', 'x.md', 'f']);
  });
});
