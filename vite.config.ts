import process from 'node:process'
import { fileURLToPath } from 'node:url'
import adapter from '@sveltejs/adapter-node'
import { sveltekit } from '@sveltejs/kit/vite'
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [
    sveltekit({
      // Compiles the <style lang="scss"> blocks
      preprocess: vitePreprocess(),
      compilerOptions: {
        // Force runes mode for the project, except for libraries. Can be removed in svelte 6.
        runes: ({ filename }) =>
          filename.split(/[/\\]/).includes('node_modules')
            ? undefined
            : true,
      },
      adapter: adapter(),
    }),
  ],
  css: {
    preprocessorOptions: {
      scss: {
        // So any component can reach the shared partials as 'styles/type', whatever folder it sits in
        loadPaths: [
          fileURLToPath(new URL('./src/lib', import.meta.url)),
        ],
      },
    },
  },
  test: {
    expect: { requireAssertions: true },
    projects: [
      {
        extends: './vite.config.ts',
        test: {
          name: 'server',
          environment: 'node',
          include: ['src/**/*.{test,spec}.{js,ts}', 'cli/**/*.{test,spec}.{js,ts}'],
          exclude: ['src/**/*.svelte.{test,spec}.{js,ts}'],
          // Each test file starts its own in-process Postgres on first use, which takes seconds with every worker
          // starting one at once
          ...process.env.TEST_DB === 'postgres' && {
            testTimeout: 30_000,
            hookTimeout: 30_000,
          },
        },
      },
    ],
  },
})
