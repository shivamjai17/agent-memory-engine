import { defineConfig } from 'vitest/config';

// The bundled Vite inside this vitest version doesn't yet recognize the
// `node:sqlite` builtin, so it tries to load it from disk and fails. This plugin
// marks it (and the bare `sqlite` id Vite derives) as external so Node resolves
// the real builtin at runtime.
const externalizeNodeSqlite = {
  name: 'externalize-node-sqlite',
  enforce: 'pre' as const,
  resolveId(id: string) {
    if (id === 'node:sqlite' || id === 'sqlite') {
      return { id: 'node:sqlite', external: true };
    }
    return null;
  },
};

export default defineConfig({
  plugins: [externalizeNodeSqlite],
  test: {
    environment: 'node',
    include: ['src/tests/**/*.test.ts'],
    server: { deps: { external: ['node:sqlite'] } },
  },
});
