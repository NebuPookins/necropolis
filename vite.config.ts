import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { execSync } from 'child_process'

const gitHash = execSync('git rev-parse --short HEAD').toString().trim();

export default defineConfig({
  plugins: [react()],
  define: {
    __GIT_HASH__: JSON.stringify(gitHash),
  },
  test: {
    // A zone west of UTC, so date tests catch UTC/local mix-ups even on UTC CI machines.
    env: { TZ: 'America/Los_Angeles' },
  },
})
