import process from 'node:process'
import { defineConfig } from 'drizzle-kit'

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/lib/server/db/schema.pg.ts',
  out: './drizzle-pg',
  dbCredentials: {
    url: process.env.DATABASE_URL ?? '',
  },
})
