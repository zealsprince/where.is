import { DATABASE_PATH, DATABASE_URL } from '$app/env/private'
import { createDb } from './client.ts'

export { createDb, type Db } from './client.ts'

export const db = createDb(DATABASE_URL ?? DATABASE_PATH)
