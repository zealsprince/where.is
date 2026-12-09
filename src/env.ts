import { building, dev } from '$app/env'
import { defineEnvVars } from '@sveltejs/kit/env'
import { parseBytes } from './lib/bytes.ts'
import { SPACE_MODES } from './lib/spaces.ts'

export const variables = defineEnvVars({
  DATABASE_PATH: {
    description: 'Path to the SQLite database file, used while DATABASE_URL is unset',
    schema: value => value || './data/where.db',
  },
  DATABASE_URL: {
    description: 'A postgres:// URL to keep the data in Postgres instead of the SQLite file',
    schema: (value) => {
      const url = value?.trim()
      if (!url)
        return undefined
      if (!/^postgres(?:ql)?:\/\//.test(url))
        throw new Error('DATABASE_URL has to be a postgres:// URL')
      return url
    },
  },
  OWNER_EMAIL: {
    description: 'Email of the one owner account, created or promoted on boot',
    // Only needed once the app starts, so builds don't need the secret
    schema: (value) => {
      if (!value?.trim()) {
        if (building)
          return undefined
        throw new Error('OWNER_EMAIL is required')
      }
      return value.trim().toLowerCase()
    },
  },
  ORIGIN: {
    description: 'Public URL of the site, for links in emails the ticker sends without a request',
    schema: (value) => {
      const origin = value?.trim().replace(/\/+$/, '')
      if (origin)
        return origin
      if (dev)
        return 'http://localhost:5173'
      if (building)
        return undefined
      throw new Error('ORIGIN is required')
    },
  },
  SPACES: {
    description: 'Who can have a space of their own at /@handle: off, invite, request or open. Off when unset',
    schema: (value) => {
      const mode = value?.trim().toLowerCase() || 'off'
      const known = SPACE_MODES.find(name => name === mode)
      if (!known)
        throw new Error(`SPACES has to be one of ${SPACE_MODES.join(', ')}`)
      return known
    },
  },
  SPACE_STORAGE_LIMIT: {
    description: 'How much storage a traveller\'s space may fill unless the owner sets otherwise, like 2 GB or 500 MB, 1 GB when unset',
    schema: (value) => {
      const text = value?.trim()
      if (!text)
        return undefined

      const limit = parseBytes(text)
      if (limit === null)
        throw new Error('SPACE_STORAGE_LIMIT has to be a size like 2 GB or 500 MB, or a number of bytes')
      return limit
    },
  },
  RESEND_API_KEY: {
    description: 'Resend API key for sending email, emails print to the console when unset',
    schema: value => value || undefined,
  },
  ORS_API_KEY: {
    description: 'OpenRouteService key for routing road legs along the roads, legs draw straight between their ends when unset',
    schema: value => value || undefined,
  },
  EMAIL_FROM: {
    description: 'Sender address for outgoing email',
    schema: value => value || 'where.is <hello@where.is.zealsprince.com>',
  },
  PHOTOS_DIR: {
    description: 'Directory for photo files when S3_BUCKET is unset',
    schema: value => value || './data/photos',
  },
  S3_BUCKET: {
    description: 'Bucket for photo files, photos go to PHOTOS_DIR when unset',
    schema: value => value || undefined,
  },
  S3_ENDPOINT: {
    description: 'S3 endpoint for the photo bucket',
    schema: value => value || 'https://t3.storage.dev',
  },
  S3_REGION: {
    description: 'S3 region for the photo bucket',
    schema: value => value || 'auto',
  },
  S3_ACCESS_KEY_ID: {
    description: 'Access key for the photo bucket',
    schema: value => value || undefined,
  },
  S3_SECRET_ACCESS_KEY: {
    description: 'Secret key for the photo bucket',
    schema: value => value || undefined,
  },
  PUBLIC_PROTOMAPS_KEY: {
    description: 'Protomaps API key for the map tiles, maps show as a paper sketch when unset',
    public: true,
    schema: value => value || undefined,
  },
})
