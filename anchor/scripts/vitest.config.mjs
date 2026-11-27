import { defineConfig } from 'vitest/config'

// Separate from the test suite: `anchor test` never picks up demo.ts.
export default defineConfig({
  root: import.meta.dirname,
  test: { include: ['demo.ts'], testTimeout: 300_000, hookTimeout: 300_000 },
})
