import { building } from '$app/env'
import { defineEnvVars } from '@sveltejs/kit/env'

export const variables = defineEnvVars({
  DATABASE_PATH: {
    description: 'Path to the SQLite database file',
    schema: value => value || './data/where.db',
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
  RESEND_API_KEY: {
    description: 'Resend API key for sending email, emails print to the console when unset',
    schema: value => value || undefined,
  },
  EMAIL_FROM: {
    description: 'Sender address for outgoing email',
    schema: value => value || 'where.is <hello@where.is.zealsprince.com>',
  },
})
