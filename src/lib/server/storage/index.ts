import { PHOTOS_DIR, S3_ACCESS_KEY_ID, S3_BUCKET, S3_ENDPOINT, S3_REGION, S3_SECRET_ACCESS_KEY } from '$app/env/private'
import { createLocalStorage, createS3Storage } from './client.ts'

export { createLocalStorage, createS3Storage, type Storage } from './client.ts'

export const usesS3 = Boolean(S3_BUCKET)

export const storage = S3_BUCKET
  ? createS3Storage({
      bucket: S3_BUCKET,
      endpoint: S3_ENDPOINT,
      region: S3_REGION,
      accessKeyId: S3_ACCESS_KEY_ID,
      secretAccessKey: S3_SECRET_ACCESS_KEY,
    })
  : createLocalStorage(PHOTOS_DIR)
