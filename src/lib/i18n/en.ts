export const en = {
  nav: {
    admin: 'Admin',
    signIn: 'Sign in',
    signOut: 'Sign out',
  },
  home: {
    heading: 'Trips',
    empty: 'No trips yet.',
  },
  trip: {
    allTrips: 'All trips',
    stops: 'Stops',
    noStops: 'No stops yet.',
  },
  dates: {
    range: '{start} to {end}',
  },
  login: {
    title: 'Sign in',
    intro: 'Pop in your email and I\'ll send you a link. If you\'re not on the list yet, it goes to me as a request.',
    sent: 'If you\'re on the list, a sign-in link is on its way. If not, I\'ve got your request.',
    email: 'Email',
    message: 'Anything you want to add?',
    submit: 'Send me a link',
  },
  verify: {
    title: 'Link expired',
    heading: 'That link didn\'t work',
    body: 'It\'s either been used already or it\'s expired.',
    retry: 'Grab a fresh one',
  },
  invite: {
    title: 'You\'ve been invited',
    intro: 'I\'d love for you to follow along. Tell me where to send your sign-in link.',
    sent: 'Check your email, your sign-in link is on its way.',
  },
  admin: {
    title: 'Admin',
    invites: {
      title: 'Invites',
      linkReady: 'Here\'s the link. It only shows this once, so copy it now:',
      note: 'Who\'s it for?',
      days: 'Expires in days (leave empty for never)',
      create: 'Create invite',
      all: 'All invites',
      noNote: 'No note',
      created: 'created {date}',
      usedBy: 'Used by {who} on {date}',
      someone: 'someone',
      expired: 'Expired {date}',
      openUntil: 'Open until {date}',
      openForever: 'Open, no expiry',
      revoke: 'Revoke',
      empty: 'No invites yet.',
    },
    requests: {
      title: 'Access requests',
      approvedNotice: 'Approved {email} and sent them a sign-in link.',
      pending: 'Pending',
      approved: 'Approved',
      denied: 'Denied',
      approve: 'Approve',
      deny: 'Deny',
      none: 'None.',
    },
  },
  errors: {
    notFound: 'Not Found',
    tripNotFound: 'Trip not found',
    invalidLocale: 'That language isn\'t available.',
    invalidEmail: 'That doesn\'t look like an email address.',
    tooManyTries: 'That\'s a lot of tries. Give it a few minutes.',
    invalidDays: 'Expiry needs to be a whole number of days.',
    requestNotFound: 'I couldn\'t find that request.',
    emailFailed: 'Approved {email}, but the email didn\'t send: {error}',
  },
  email: {
    login: {
      subject: 'Your sign-in link',
      body: 'Hey,\n\nHere\'s your link to sign in:\n\n{link}\n\nIt works once and expires in 15 minutes. If you didn\'t ask for it, just ignore this.\n\nAndy\n',
    },
    welcome: {
      subject: 'You\'re in',
      body: 'Hey,\n\nYou\'re on the list, so you can see where I\'ve been and where I\'m headed. Here\'s your link to sign in:\n\n{link}\n\nIt works once and expires in 15 minutes.\n\nAndy\n',
    },
  },
} as const

type Widen<T> = { [K in keyof T]: T[K] extends string ? string : Widen<T[K]> }

export type Messages = Widen<typeof en>
