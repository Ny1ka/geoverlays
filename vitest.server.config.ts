import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [
    cloudflareTest(async () => ({
      main: './src/server/index.ts',
      miniflare: {
        compatibilityDate: '2026-12-01',
        d1Databases: ['DB'],
        kvNamespaces: ['FONTS'],
        bindings: { TEST_MIGRATIONS: await readD1Migrations('./migrations') },
      },
    })),
  ],
  test: { include: ['test/server/**/*.test.ts'] },
});
