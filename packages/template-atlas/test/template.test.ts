import { describe, expect, it } from 'vitest';
import { templateDescriptor } from '../src/template';

describe('Repository Atlas template descriptor', () => {
  it('uses the approved baseline key and route', () => {
    expect(templateDescriptor.key).toBe('atlas');
    expect(templateDescriptor.route).toBe('/atlas');
  });

  it('describes the existing repository explorer', () => {
    expect(templateDescriptor.title).toBe('Repository Atlas');
    expect(templateDescriptor.summary).toContain('baseline KBX repository explorer');
  });
});
