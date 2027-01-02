import { describe, expect, it } from 'vitest';
import { nodeIdFromPath } from '../useKeyboardNav';

describe('nodeIdFromPath', () => {
  it('keeps literal percent escapes distinct from directory separators', () => {
    const ids = ['file-docs/a.md', 'file-docs%2Fa.md', 'file-docs%252Fa.md', 'file-λ?#%.md'];
    const paths = ids.map(id => `/node/${encodeURIComponent(id)}?source=bookmark#top`);
    expect(paths.map(nodeIdFromPath)).toEqual(ids);
  });

  it.each([
    ['node/readme', 'readme'],
    ['/Node/%72eadme/', 'readme'],
    ['/%6Eode/readme', 'readme'],
    ['/node/100%', '100%'],
    ['/node/%E0%A4', '%E0%A4'],
    ['/node/a/b', null],
    ['/overview?next=/node/readme', null],
  ])('reads %s without throwing', (path, expected) => {
    expect(nodeIdFromPath(path)).toBe(expected);
  });
});
