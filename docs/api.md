# API

A JSON API under `/api` for scripts and CLIs. It does what the admin pages do and goes through the same code, so followers get the same notifications and places get geocoded the same way.

## Auth

Every request carries an API key from `/admin/keys` as a bearer token:

```
Authorization: Bearer wis_...
```

A missing, unknown or revoked key gets `401 { "error": "unauthorized" }` with `WWW-Authenticate: Bearer`. The API never reads the session cookie.

## Requests

Bodies are JSON objects with flat values: strings, numbers, booleans or null. A nested object or array is a 400. Photo uploads are the one exception and use multipart form data.

A `POST`, `PUT`, `PATCH` or `DELETE` needs either a `Content-Type: application/json` header, even with no body, or an `Origin` header equal to the site. Without one of those SvelteKit answers 403 as a cross-site form submission before the request reaches the API. A multipart upload always needs the `Origin` header. The CLI sends both on every request.

Fields left out of a create are left to their defaults. `PUT /api/trips/[slug]` replaces every field, so anything it leaves out goes back to its default. `PATCH` changes only the fields it sends, and `null` clears an optional one.

Dates are `YYYY-MM-DD`. `visibility` is `public`, `guests` or `private` and defaults to `guests`. `lat` and `lng` take numbers or numeric strings.

A trip's `ink` is `red`, `navy`, `green`, `plum`, `teal`, `ochre` or `sepia`, and its `stamp` is `entry`, `round`, `oval`, `box`, `hex`, `octagon`, `ticket`, `arch` or `scallop`. They colour the trip's stamps, pins and string and shape its passport stamp. Left out or `null`, the site picks both from the trip's id.

A trip's `mode` is `flight`, `train`, `road`, `ship` or `hike`: how I got there. It marks the passport stamp and styles every leg of the string. A leg by `road` follows the roads, and one by `hike` the trails. A stop's `arrivedBy` takes the same values and overrides the trip's mode for the leg into that stop. Both are optional. A stop with `base` set to true is somewhere the trip ran from: it's on the map without a number.

Path ids are positive integers. Anything else is a 404.

## Notifications

Creating a trip, a journal entry, photos or a ping tells followers, and so does a PUT or PATCH that takes a private trip visible. Planning a Someday place tells the people following it. Send `"notify": false` in the body, or a `notify=false` field in a multipart upload, to stay quiet, which is what a backfill of old trips wants.

## Geocoding

Creating a stop, pin or ping without `lat` and `lng` looks the place up by name, and the response carries `geocodeFailed`. A stop the lookup can't find is saved without coordinates and comes back with `geocodeFailed: true`. A pin or ping it can't find is refused with a 400. A ping created with `lat` and `lng` and no `place` goes the other way and takes the name of the town at those coordinates, along with its country, and is refused with a 400 when the map has no name for them. A Someday place works like a stop on a create, and both are looked up again on a PATCH that clears their coordinates.

## Responses

A create answers 201 with the new row, an update or move answers 200 with the row, and a delete answers 204 with no body. A move at the end of its list leaves the row where it is.

Errors are JSON:

- `400 { "error": "errors.titleRequired", "message": "..." }` when a field fails validation. `error` is the message key and `message` is its English text.
- `400 { "error": "bad_request", "message": "..." }` when the body can't be read.
- `404 { "error": "not_found" }` for an unknown slug or id.
- `405` for a method the path doesn't have.

## Endpoints

### Trips

- `GET /api/trips`: every trip as `id`, `slug`, `title`, `startDate`, `endDate`, `visibility`, `updatedAt`, newest start date first.
- `POST /api/trips`: `title`, `startDate`, `endDate`, `summary`, `visibility`, `ink`, `stamp`, `mode`, `slug`, `notify`. Without a `slug` it comes from the title.
- `GET /api/trips/[slug]`: the trip with `stops` in order (each with its `dayTrips` and their `pins`), `entries` and `photos`.
- `PUT /api/trips/[slug]`: `title`, `startDate`, `endDate`, `summary`, `visibility`, `ink`, `stamp`, `mode`, `slug`, `notify`. Updates the trip with that slug, or creates it under that slug with a 201, so a script can run it again safely. A `slug` in the body is used in place of the path slug, so on an existing trip it renames it. The slug has to be lowercase letters, digits and single hyphens already.
- `PATCH /api/trips/[slug]`: the same fields as the PUT, `notify` included.
- `DELETE /api/trips/[slug]`: the trip with everything in it, photo files and the pings tied to it included.

### Stops

- `POST /api/trips/[slug]/stops`: `name`, `country`, `lat`, `lng`, `arriveOn`, `departOn`, `arrivedBy`, `base`, `note`. Answers with `geocodeFailed`.
- `PATCH /api/stops/[id]`: the same fields. Answers with `geocodeFailed`.
- `DELETE /api/stops/[id]`
- `POST /api/stops/[id]/move`: `direction`, either `up` or `down`.

### Legs

How I actually travelled, where a straight line won't do. A leg's `segment` is `out` (from home to the first stop), `back` (from the last stop home) or `arrive` (into the stop named by `stopId`, which has to be one of the trip's). A stretch with legs is drawn as them, in order, instead of the straight line. Both ends need coordinates. `mode` takes the trip's values, `date` is optional and `label` names the leg, a flight number say. Out and back legs only reach signed-in readers on the site, since they start and end at home.

- `POST /api/trips/[slug]/legs`: `segment`, `stopId`, `fromName`, `fromLat`, `fromLng`, `toName`, `toLat`, `toLng`, `mode`, `date`, `label`.
- `PATCH /api/legs/[id]`: the same fields. A leg moved to another stretch goes to the end of it.
- `DELETE /api/legs/[id]`
- `POST /api/legs/[id]/move`: `direction`, within its stretch.

`GET /api/trips/[slug]` carries the trip's `legs`. A leg with `recorded` set runs along a GPS track laid on it from the trip page rather than a routed path, and its `ascent` is the metres climbed when the track had heights.

### Journal entries

- `POST /api/trips/[slug]/entries`: `date`, `body`, `title`, `stopId`, `notify`. `stopId` has to be a stop of the same trip.
- `PATCH /api/entries/[id]`: `date`, `body`, `title`, `stopId`.
- `DELETE /api/entries/[id]`

### Photos

- `POST /api/trips/[slug]/photos`: multipart with one or more `photos` files (JPEG, PNG or WebP, 25 MB each), plus `caption`, `stopId`, `visibility` and `notify`. The caption, stop and visibility go on every photo in the upload. Answers 201 with `{ added, failures }`, where each failure is `{ name, error, message }`. When no photo made it, it answers 400 with the first failure's `error` and `message` alongside the same fields.
- `PATCH /api/photos/[id]`: `caption`, `stopId`, `visibility`.
- `DELETE /api/photos/[id]`: the row and its files.
- `POST /api/photos/[id]/move`: `direction`.

A photo's `visibility` holds it back further than its trip: `guests` shows it to signed-in guests only, `private` to me only, and `null` leaves it to whoever can see the trip. It can't show a photo wider than its trip, so there is no `public`. Private photos don't count towards what followers are told.

### Day trips and pins

- `POST /api/stops/[id]/daytrips`: `title`, `date`, `note`.
- `PATCH /api/daytrips/[id]`: the same fields.
- `DELETE /api/daytrips/[id]`
- `POST /api/daytrips/[id]/move`: `direction`.
- `POST /api/daytrips/[id]/pins`: `name`, `lat`, `lng`, `note`. Without coordinates the name is looked up near the base stop's country. Answers with `geocodeFailed`.
- `PATCH /api/pins/[id]`: the same fields.
- `DELETE /api/pins/[id]`
- `POST /api/pins/[id]/move`: `direction`.

### Pings

- `GET /api/pings`: every ping, newest first, with its `tripTitle`.
- `POST /api/pings`: `place`, `country`, `lat`, `lng`, `note`, `visibility`, `pingedAt`, `tripId`, `stopId`, `notify`. `pingedAt` is `YYYY-MM-DDTHH:MM` or a full ISO timestamp and defaults to now. Without a zone it's read in the server's time zone. `stopId` needs a `tripId` and has to be one of its stops. Answers with `geocodeFailed`.
- `PATCH /api/pings/[id]`: the same fields except `notify`.
- `DELETE /api/pings/[id]`

### Someday

Places I want to go without a date yet. `visibility` defaults to `public` here.

- `GET /api/someday`: every place by name, with its `tripId`, `tripSlug` and `tripTitle` once it's planned.
- `POST /api/someday`: `name`, `country`, `lat`, `lng`, `note`, `visibility`. Answers with `geocodeFailed`.
- `PATCH /api/someday/[id]`: the same fields. Answers with `geocodeFailed`.
- `DELETE /api/someday/[id]`
- `POST /api/someday/[id]/plan`: either `tripSlug` for a trip that's already there, or `startDate`, `endDate`, `title` and `visibility` for a new one, plus `notify`. A new trip takes the place's name as its title unless `title` says otherwise, defaults to `guests`, and gets one stop at the place, looked up like any stop when the place has no coordinates. Answers 200 with the place, its `trip` and `geocodeFailed`. Sending `tripSlug` with new-trip fields is a 400, and so is a `tripSlug` that matches no trip.

Planning tells the place's followers who can see the trip. A new trip also tells everyone following everything, the way creating one does, and they don't get the place on top of it. Linking a trip that's already there only tells the place's followers.
