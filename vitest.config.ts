import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html', 'lcov'],
      include: ['src/**/*.ts'],
      exclude: ['src/devicon-data.ts', 'src/types/**/*.d.ts'],
      thresholds: {
        statements: 85,
        branches: 70,
        functions: 90,
        lines: 88,
      },
    },
  },
});
