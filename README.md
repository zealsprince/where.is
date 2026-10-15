# where.is.zealsprince.com

Where the Andy going? A travel log with trips, stops, photos and a map, shared with the people I invite.

## Development

Requirements: Nix with direnv, or Node 24.

```sh
npm install
npm run dev
npm run lint
npm run check
npm test
npm run build
```

## Deployment

Requirements: a Fly.io account and Tigris buckets for Litestream and photos.

```sh
fly launch --no-deploy
fly volumes create data --region yyz --size 1
fly secrets set LITESTREAM_BUCKET=... LITESTREAM_ACCESS_KEY_ID=... LITESTREAM_SECRET_ACCESS_KEY=... OWNER_EMAIL=... RESEND_API_KEY=... EMAIL_FROM=... S3_BUCKET=... S3_ACCESS_KEY_ID=... S3_SECRET_ACCESS_KEY=... PUBLIC_PROTOMAPS_KEY=...
fly deploy
```

Pushes to `main` deploy through GitHub Actions once CI passes, which needs a `FLY_API_TOKEN` repository secret from `fly tokens create deploy`.

## License

[AGPL-3.0](LICENSE)
