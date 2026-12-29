import { describe, expect, it } from 'vitest';
import { PRESENTATION_BOUNDARY_POLICY, TEMPLATE_KEYS } from '../src';

describe('template contracts', () => {
  it('exports the three template keys in canonical order', () => {
    expect(TEMPLATE_KEYS).toEqual(['atlas', 'brief', 'field-guide']);
  });

  it('exports the presentation-only boundary policy contract', () => {
    expect(PRESENTATION_BOUNDARY_POLICY).toEqual({
      allowedEngineEntryPoints: ['@anokye-labs/kbexplorer-engine/browser'],
      additionalEngineEntryPointsByTemplate: {
        atlas: [
          '@anokye-labs/kbexplorer-engine',
          '@anokye-labs/kbexplorer-engine/sources',
          '@anokye-labs/kbexplorer-engine/store',
        ],
        brief: [],
        'field-guide': [],
      },
      forbiddenRootSourcePrefixes: ['src/engine', 'src/representation/targets'],
      forbiddenTemplateInternalSubpaths: ['/src/', '/test/'],
      forbiddenDomTokens: ['window', 'document', 'HTMLElement', 'import.meta.env'],
    });
  });
});
