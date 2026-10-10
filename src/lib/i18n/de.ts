import type { Messages } from './en.ts'

export const de: Messages = {
  nav: {
    admin: 'Admin',
    signIn: 'Anmelden',
    signOut: 'Abmelden',
  },
  home: {
    heading: 'Reisen',
    empty: 'Noch keine Reisen.',
  },
  trip: {
    allTrips: 'Alle Reisen',
    stops: 'Stationen',
    noStops: 'Noch keine Stationen.',
  },
  dates: {
    range: '{start} bis {end}',
  },
  login: {
    title: 'Anmelden',
    intro: 'Gib deine E-Mail-Adresse ein und ich schick dir einen Link. Wenn du noch nicht auf der Liste stehst, landet sie bei mir als Anfrage.',
    sent: 'Wenn du auf der Liste stehst, ist dein Anmeldelink unterwegs. Wenn nicht, hab ich deine Anfrage bekommen.',
    email: 'E-Mail',
    message: 'Möchtest du noch was dazuschreiben?',
    submit: 'Schick mir einen Link',
  },
  verify: {
    title: 'Link abgelaufen',
    heading: 'Der Link hat nicht funktioniert',
    body: 'Entweder wurde er schon benutzt oder er ist abgelaufen.',
    retry: 'Hol dir einen neuen',
  },
  invite: {
    title: 'Du bist eingeladen',
    intro: 'Ich würde mich freuen, wenn du mitliest. Sag mir, wohin ich deinen Anmeldelink schicken soll.',
    sent: 'Schau in dein Postfach, dein Anmeldelink ist unterwegs.',
  },
  admin: {
    title: 'Admin',
    invites: {
      title: 'Einladungen',
      linkReady: 'Hier ist der Link. Er wird nur einmal angezeigt, also kopier ihn jetzt:',
      note: 'Für wen ist sie?',
      days: 'Gültig für so viele Tage (leer lassen, wenn sie nie ablaufen soll)',
      create: 'Einladung erstellen',
      all: 'Alle Einladungen',
      noNote: 'Keine Notiz',
      created: 'erstellt am {date}',
      usedBy: 'Eingelöst von {who} am {date}',
      someone: 'jemandem',
      expired: 'Abgelaufen am {date}',
      openUntil: 'Offen bis {date}',
      openForever: 'Offen, ohne Ablaufdatum',
      revoke: 'Widerrufen',
      empty: 'Noch keine Einladungen.',
    },
    requests: {
      title: 'Zugangsanfragen',
      approvedNotice: '{email} ist freigeschaltet und hat einen Anmeldelink bekommen.',
      pending: 'Offen',
      approved: 'Freigeschaltet',
      denied: 'Abgelehnt',
      approve: 'Freischalten',
      deny: 'Ablehnen',
      none: 'Keine.',
    },
  },
  errors: {
    notFound: 'Nicht gefunden',
    tripNotFound: 'Reise nicht gefunden',
    invalidLocale: 'Diese Sprache gibt es hier nicht.',
    invalidEmail: 'Das sieht nicht nach einer E-Mail-Adresse aus.',
    tooManyTries: 'Das waren ganz schön viele Versuche. Probier es in ein paar Minuten nochmal.',
    invalidDays: 'Die Gültigkeit muss eine ganze Zahl von Tagen sein.',
    requestNotFound: 'Diese Anfrage hab ich nicht gefunden.',
    emailFailed: '{email} ist freigeschaltet, aber die E-Mail ging nicht raus: {error}',
  },
  email: {
    login: {
      subject: 'Dein Anmeldelink',
      body: 'Hey,\n\nhier ist dein Link zum Anmelden:\n\n{link}\n\nEr funktioniert einmal und läuft nach 15 Minuten ab. Falls du ihn nicht angefordert hast, ignorier diese Mail einfach.\n\nAndy\n',
    },
    welcome: {
      subject: 'Du bist dabei',
      body: 'Hey,\n\ndu stehst auf der Liste, also kannst du sehen, wo ich schon war und wo es als Nächstes hingeht. Hier ist dein Link zum Anmelden:\n\n{link}\n\nEr funktioniert einmal und läuft nach 15 Minuten ab.\n\nAndy\n',
    },
  },
}
