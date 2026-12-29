import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';

export function readWikipediaConfig(contentDirectory) {
  let raw;
  for (const path of [
    join(contentDirectory, 'config.yaml'),
    join(contentDirectory, 'config.yml'),
    join(contentDirectory, '..', 'config.yaml'),
  ]) {
    try {
      raw = readFileSync(path, 'utf8');
      break;
    } catch (error) {
      if (!['ENOENT', 'ENOTDIR', 'EISDIR'].includes(error.code)) throw error;
    }
  }
  if (raw === undefined) throw new Error(`No config.yaml or config.yml found for ${contentDirectory}`);
  return parse(raw);
}
