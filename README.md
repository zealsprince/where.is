# where.is

Where the Andy going? A travel log with trips, stops, photos and a map, shared with the people I invite.

<img width="1920" height="1110" alt="1" src="https://github.com/user-attachments/assets/76784775-5117-440c-9dca-24e02b4cef3c" />

|   |   |   |
|---|---|---|
|  <img width="1920" height="1120" alt="2" src="https://github.com/user-attachments/assets/2f3471a5-371b-4102-a287-b69adc8faabe" /> | <img width="1920" height="1120" alt="3" src="https://github.com/user-attachments/assets/c9dda54a-b614-473b-b2e1-f4cfd62d93d0" />  |<img width="1920" height="1118" alt="4" src="https://github.com/user-attachments/assets/f8fcb849-cea4-41bf-96f2-c65595af6ac6" />|

## Development

Requirements: Nix with direnv, or Node 24.

```sh
npm install
npm run dev
npm run lint
npm run check
npm test
npm run test:postgres
npm run build
```

`npm run test:postgres` runs the tests on an in-process Postgres instead of SQLite.

### Postgres

The data lives in SQLite at `DATABASE_PATH` unless `DATABASE_URL` is set to a Postgres URL:

```sh
DATABASE_URL=postgres://user:password@host:5432/where
```

### Spaces

`SPACES` sets who besides the owner can keep trips, at `/@handle`:

```sh
SPACES=off      # nobody, the default
SPACES=invite   # the owner hands spaces out from /admin/site/travellers
SPACES=request  # signed-in users ask from /space, the owner answers
SPACES=open     # signed-in users make their own from /space
```

With spaces on, the owner's space stays at `/` until they pick a handle on `/admin/site/settings`. Then `/` becomes the site's front page and the owner's space moves to `/@handle`.

`SPACE_STORAGE_LIMIT` is how much storage a traveller's photos may fill unless it's set otherwise on `/admin/site/travellers`, 1 GB when unset. A KB is 1024 bytes:

```sh
SPACE_STORAGE_LIMIT=1GB
```

Sign-ups are a switch on `/admin/site/settings`, off by default and only there while spaces are on. With them open, an email with no account gets a sign-in link too, and the account is made when the link is used.

### CLI

`npm run where` drives the JSON API from a shell. It needs two variables: `WHERE_API_URL` is the site origin and `WHERE_API_KEY` is a key from `/admin/keys`. Locally they live in `.env.cli`.

```sh
npm run where -- trip put portugal-2026 --title Portugal --start-date 2026-05-01 --quiet
```

#### Backfill

`draft flighty` turns a Flighty CSV export into one JSON draft per trip in `drafts/`, which git ignores because it holds private trip data. `import` sends drafts to the site without telling followers, and leaves a trip's existing stops and entries alone unless `--replace-stops` is given. A trip that's already on the site keeps its visibility.

```sh
npm run where -- draft flighty <csv> [--out <dir>] [--home <IATA,IATA>] [--force]
npm run where -- import <file...> [--replace-stops]
```

Draft, edit the drafts, import them, then flip each finished trip to public:

```sh
npm run where -- trip patch <slug> --visibility public --quiet
```

## Deployment

Requirements: a Fly.io account and Tigris buckets for Litestream and photos.

```sh
fly launch --no-deploy
fly volumes create data --region fra --size 1
fly secrets set LITESTREAM_BUCKET=... LITESTREAM_ACCESS_KEY_ID=... LITESTREAM_SECRET_ACCESS_KEY=... OWNER_EMAIL=... RESEND_API_KEY=... ORS_API_KEY=... EMAIL_FROM=... S3_BUCKET=... S3_ACCESS_KEY_ID=... S3_SECRET_ACCESS_KEY=... PUBLIC_PROTOMAPS_KEY=...
fly deploy
```

Pushes to `main` deploy through GitHub Actions once CI passes, which needs a `FLY_API_TOKEN` repository secret from `fly tokens create deploy`.

## License

[AGPL-3.0](LICENSE)
