import { DATABASE_PATH } from '$app/env/private'
import { createDb } from './client.ts'

export { createDb, type Db } from './client.ts'

export const db = createDb(DATABASE_PATH)
