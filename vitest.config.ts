import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: [
      'packages/template-atlas/src/**/__tests__/**/*.test.ts',
      'scripts/**/__tests__/**/*.test.js',
      'twins/**/__tests__/**/*.test.{js,mjs,ts}',
      'tests/**/*.test.{js,mjs,ts}',
      'tests/golden/**/*.test.ts',
      'packages/*/test/**/*.test.ts',
    ],
    exclude: ['**/node_modules/**', '**/fluentui-system-icons/**', '**/dist/**'],
    testTimeout: 10000,
    coverage: {
      provider: 'v8',
      include: ['packages/*/src/**/*.{ts,tsx}'],
      exclude: ['**/__tests__/**', '**/*.test.{ts,tsx}', '**/*.d.ts', '**/generated/**'],
      reporter: ['text-summary', 'json-summary'],
      // Floors measured on main (Dec 2026), rounded down. Never lower them; raise
      // them when coverage rises.
      thresholds: {
        statements: 45,
        branches: 39,
        functions: 39,
        lines: 46,
        // Pure-logic modules already at 100%: keep them there.
        'packages/template-atlas/src/theme/color.ts': { 100: true },
        'packages/template-atlas/src/landing/resolveLanding.ts': { 100: true },
        'packages/template-atlas/src/representation/registry.ts': { 100: true },
        'packages/template-atlas/src/engine/providers/rich-markdown/shims/path.ts': { 100: true },
      },
    },
  },
});
