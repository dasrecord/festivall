# festivall-website

This template should help get you started developing with Vue 3 in Vite.

## Recommended IDE Setup

[VSCode](https://code.visualstudio.com/) + [Volar](https://marketplace.visualstudio.com/items?itemName=Vue.volar) (and disable Vetur) + [TypeScript Vue Plugin (Volar)](https://marketplace.visualstudio.com/items?itemName=Vue.vscode-typescript-vue-plugin).

## Type Support for `.vue` Imports in TS

TypeScript cannot handle type information for `.vue` imports by default, so we replace the `tsc` CLI with `vue-tsc` for type checking. In editors, we need [TypeScript Vue Plugin (Volar)](https://marketplace.visualstudio.com/items?itemName=Vue.vscode-typescript-vue-plugin) to make the TypeScript language service aware of `.vue` types.

If the standalone TypeScript plugin doesn't feel fast enough to you, Volar has also implemented a [Take Over Mode](https://github.com/johnsoncodehk/volar/discussions/471#discussioncomment-1361669) that is more performant. You can enable it by the following steps:

1. Disable the built-in TypeScript Extension
    1) Run `Extensions: Show Built-in Extensions` from VSCode's command palette
    2) Find `TypeScript and JavaScript Language Features`, right click and select `Disable (Workspace)`
2. Reload the VSCode window by running `Developer: Reload Window` from the command palette.

## Customize configuration

See [Vite Configuration Reference](https://vitejs.dev/config/).

### Reunion theme

The shared Reunion palette, fonts, and page-level styles live in
[`src/assets/reunion-theme.css`](src/assets/reunion-theme.css). The route-scoped
theme is applied in [`src/App.vue`](src/App.vue); festival dates and pricing
remain in [`src/config/festivalConfig.js`](src/config/festivalConfig.js).
Specialized screens can use the `--reunion-*` tokens while retaining their own
status colors and layout. The homepage's icon categories live in
[`src/data/reunionIconMarquees.js`](src/data/reunionIconMarquees.js).
The team marquee and team-page portraits share
[`src/data/reunionTeam.js`](src/data/reunionTeam.js); keep that roster aligned
with the active team cards in the team page.

### Festivall admin theme

Short Links and Livestream Artist Intake share the Budget-inspired dark tool
theme in [`src/assets/festivall-admin.css`](src/assets/festivall-admin.css).
Styles and semantic `--admin-*` tokens are contained by `.festivall-admin`, so
public festival pages and the artist-facing intake form retain their own styling.
The tools use a Festivall emblem banner, charcoal panels, baby-blue actions, and
readable mobile controls. Change the shared tokens to evolve the parent
Festivall brand without introducing Reunion-specific styling into these tools.
Budget itself is unchanged.

## Project Setup

```sh
npm install
```

### Compile and Hot-Reload for Development

```sh
npm run dev
```

### Type-Check, Compile and Minify for Production

```sh
npm run build
```

### Lint with [ESLint](https://eslint.org/)

```sh
npm run lint
```

### Festivall vanity short links

Signed-in Reunion admins can create and manage short links at
[`/admin/short-links`](https://festivall.ca/admin/short-links). A link such as
`festivall.ca/s/tickets` redirects to its HTTP or HTTPS destination. Links are
stored in the Festivall Firestore project's `short_links` collection, and only
the admin UIDs in `functions/admin-uids.js` can create, edit, list, or delete
them. Public visitors can only resolve a link.

Build the website, then deploy the redirect function and the Hosting rewrites:

```sh
npm run build
firebase deploy --only functions:shortLinks,hosting --project festivall-6969
```

For local testing, run `npm run dev` and sign in with an existing Festivall
admin account. Vite runs the same short-link handler with local storage in
`.short-links.local` (ignored by Git), not Firestore. Test links use the local
dev server's origin, persist across server restarts, and are not published to
festivall.ca. Firebase Authentication still verifies real admin ID tokens.
Restart the dev server after pulling changes to its middleware.

The website's normal Hosting workflow does not deploy Cloud Functions. An
HTML response from `/api/short-links` on the live site means the request is
reaching the SPA instead of the function; verify that both the function and
Hosting rewrites have been deployed. Cloud Functions, Cloud Run, and Firestore
usage may incur charges.

### Wedding booking intake

Public page at `/wedding-intake` (linked from Services). Submissions go straight
to the Festivall Firestore collection `wedding_inquiries`; the live estimate uses
`functions/wedding-pricing.js` (rates in `WEDDING_RATES`; run
`node --test wedding-pricing.test.js` in `functions/` after changing them).
Signed-in admins review requests at `/admin/weddings` and set each status. The
music section stores one `songs` array per request (category, track, link).

The Festivall Firestore rules live in `firestore.rules` and deploy with
`firebase deploy --only firestore:rules --project festivall-6969`. They keep the
existing open access for other collections and lock `wedding_inquiries` and
`wedding_drafts` down. The `wedding_inquiries` block below is the admin-only rule
(replace the admin UID with yours):

```text
match /wedding_inquiries/{id} {
  allow create: if request.resource.data.status == 'new'
    && request.resource.data.source == 'website'
    && request.resource.data.email is string
    && request.resource.data.email.size() < 200;
  allow read, update: if request.auth != null
    && request.auth.uid == 'dAqoRFRNBGS8gXJ9gGAOMmIMIuO2';
  allow delete: if false;
}
```

Save and resume: a visitor can email themselves a 5-character code from the form.
`POST /api/wedding-draft/save` stores the draft in the Firestore collection
`wedding_drafts` (written by the Cloud Function with the Admin SDK, so it needs no
client rule and stays closed to browsers) and sends the code through the relay at
`/wedding_email`. The relay route must exist on `relayproxy.vercel.app` before
this goes live. Codes expire after 30 days. `POST /api/wedding-draft/load` returns
the draft only when the code and email match. The `weddingDrafts` function and its
`/api/wedding-draft/**` rewrite in `firebase.json` must be deployed with the site.
Run `node --test wedding-drafts.test.js` in `functions/` after changing it.


Signed-in Festivall admins can open **Livestream Artist Intake** from the
dashboard at `/admin/livestreams`. Create a title/date matching your existing
Google Calendar event, then copy the intake link into an SMS, email, or calendar
invite. Calendar remains the source of truth for time, location, and invitations:
this feature does not read your calendar or send messages. Do not put a home
address or other private scheduling details in the intake title.

Artists do not need an account. The link collects a display name and Instagram
handle, plus optional Festivall `id_code`, marquee shout-outs (one per line),
logo/headshot URLs, and additional asset URLs. File uploads are not included;
artists should enable link access to their files. A successful submission is
stored in Festivall Firestore under
`livestream_intakes/{streamId}/artists/{submissionId}`. Retrying the same form
request does not duplicate or overwrite it. Artists should contact the organizer
for corrections; separate submissions can be reviewed/excluded in the admin UI.
Use **Refresh submissions** for new entries and **Close intake** when collection
is finished. Anyone with the unguessable intake link can submit while it is open;
share it privately, not as a public website link.
For the occasional two-DJ set, enable **Playing with another artist?**, choose
**B2B**, **Tag team**, or **Performing together**, and enter the second artist's
name and Instagram handle. Their ID code, logo/headshot, and other asset links
are optional. Submit once for the whole set; shout-outs are shared. Disabling
the option excludes the second artist from the submission, even if fields were
previously filled in. Admin review shows both profiles and offers independent
historical ID-code lookup for each. Existing solo entries need no migration.

Intake pages are noindexed. Direct visits skip Meta Pixel and reCAPTCHA scripts;
Google Analytics collection is disabled after visiting an intake route until
the next full page load, so later pages cannot report the invitation URL as a
referrer. Public-page scripts initialize when navigating away from the intake.

The optional code is self-reported, not authentication. Admins can explicitly
look up matching records in the Reunion project's current/prior-year participant
collections and `applications_2025` / `orders_2025`, using their existing
Firestore permissions. Multiple matches are shown for manual review; historical
records are never automatically changed or disclosed to the artist. Earlier
years available only in the badge-history CSV cannot be matched by ID code.

Review/select the desired artist entries before export:

- **Copy marquee** or **Download .txt** produces one UTF-8 line containing artist
  names, Instagram handles, and shout-outs separated by ` | `.
- **Copy artist TSV** or **Download .tsv** produces a header plus one row per
  selected set, with columns `artist_name`, `instagram`, `shoutouts`,
  `logo_url`, `headshot_url`, `additional_asset_urls`. Multiple shout-outs or
  asset links within a cell use ` | `; tabs/newlines in text become spaces.
  If any selected set has a second artist, six columns are appended:
  `set_format`, `second_artist_name`, `second_instagram`, `second_logo_url`,
  `second_headshot_url`, `second_additional_asset_urls`. Format values are `b2b`,
  `tag-team`, or `together`; solo rows use `solo` and empty second-artist cells.
  Solo-only exports keep the original six-column format. The marquee includes
  both artists' names/handles with the set format between them, followed by
  shared shout-outs once.
- ID codes, submission metadata, and past participant details are not exported.

In TouchDesigner, paste the marquee into a **Text DAT**, or save the `.txt`
locally and set the DAT's **File** parameter to that path. Enable **Sync to File**
for external file changes. For the structured file, use a **Table DAT** with a
tab delimiter and the `.tsv` file. Share-page URLs return HTML, not raw image
data: download the linked logo/headshot separately, or use a direct image URL.
Exports are snapshots: after new submissions or changes to your selection,
download again and replace the file at the same path. There is no live remote
feed in this version.

Before deployment, protect the new collection in the Festivall project's existing
Firestore rules. Browser reads/writes should be denied for both the parent and
all subcollections; the Cloud Function uses Admin SDK access. Do not replace
the project's entire ruleset with this snippet, and remove/adjust any overlapping
wildcard allow rules, because Firestore grants access if **any** rule allows it:

```text
match /livestream_intakes/{document=**} {
  allow read, write: if false;
}
```

Deploy to the **Festivall** project, separately from the Reunion live bridge:

```sh
npm run build
firebase deploy --only functions:livestreamIntake,hosting --project festivall-6969
```

For local development, run `npm run dev` and sign in with an existing Festivall
admin account. Vite runs the same intake handler with a private local store in
`.livestreams.local` (ignored by Git), not production Firestore. The file persists
across restarts; no Firebase emulator is required. Restart Vite after pulling
middleware changes. Admin token verification and historical lookup use the
existing real accounts/permissions. Localhost intake links are only usable on
the same computer; deploy before sending links to artists. Cloud Functions and
Firestore usage on the deployed service may incur charges.

Focused checks:

```sh
node --test functions/livestream-handler.test.js scripts/dev-livestreams.test.js src/utils/livestreamExport.test.js
npm run type-check
```

### Shout-out badges

Live shout-outs and the paint pad are separately enabled supporter features. Set
`shoutout_access: true` on a participant's ticket for shout-outs and
`paint_access: true` for the paint pad. The bridge checks the appropriate flag
for live and replayed shout-outs and for paint strokes, caching access checks for
30 seconds; restart the bridge after updating its code. Existing paint access
does not automatically grant shout-out access. The bridge uses ticket IDs as
identifiers, not authentication: protect participant records and live-input
writes with appropriate Firestore security rules.

Signed-in Reunion admins (the UIDs in `functions/admin-uids.js`) can also use
both live features without changing ticket flags. When a ticket lacks the
relevant flag, the website sends the admin's Festivall Firebase ID token to
the Reunion `adminLiveInput` Cloud Function. The function verifies the token
and admin UID, then signs the input for the bridge; the token is not stored in
Firestore. Normal supporter access and shout-out rate limits still apply.

The function is deployed separately from the website to the Reunion project:

```sh
npm ci --prefix functions
firebase deploy --only functions:adminLiveInput --project reunionfestivall
```

`functions/.env.reunionfestivall` identifies the Festivall authentication
project. The Reunion project's Secret Manager secret `LIVE_BRIDGE_ADMIN_SECRET`
must match the value of the same variable in the live bridge's private `.env`.
Keep that value secret and never commit it; restart the bridge after changing
it. Changing the secret also invalidates older signed admin shout-outs in the
replay. A new installation must create the secret in Secret Manager, configure
the same value on the bridge host, and deploy the function. Cloud Functions,
Cloud Run, and Secret Manager may incur charges. The existing hosting workflow
deploys the website only, not the function.

The badge sync combines `src/data/badge_history.csv` (2021–2024 aggregate counts)
with all records in `orders_2025`, `applications_2025`, and `participants_2026`.
Emails are trimmed and case-normalized, and each later year counts once per email.
Document IDs are SHA-256 hashes of the normalized emails; plaintext emails are not
stored in the badge collection. The hashes and ticket IDs are still sensitive data.
Ticket IDs from the source records are associated with their email's badge. The
bridge looks up the ID sent with the shout-out to find that badge; it does not
send the participant's email to TouchDesigner. Historical entries without a ticket
ID are retained, but cannot be matched to a shout-out until a later sync finds an
associated source record. A changed email or ticket ID also requires another sync.
2021–2022 history is incomplete and included where manually known.
The CSV count must not include 2025 or 2026, which are added from Firestore.
Records without a valid email are skipped and reported.

With the reunion admin credential in the local `.env`, preview and then update
the `participant_badges` collection:

```sh
npm run sync-badges
npm run sync-badges -- --write
```

Re-run after source records change. The sync marks no-longer-present badge records
inactive without deleting them. Protect this collection and the participant data
with Firestore security rules; email matching and ticket ID codes are not authentication.
The shout-out panel reads the badge associated with the ticket ID. The live bridge
sends `badgeNumber` with each shout-out, or `null` when no badge is matched; it
does not send a duration. TouchDesigner should multiply a matched badge by 10
seconds and use 5 seconds for an unmatched shout-out. The bridge does not hide
text on its own. Badge reads in the browser require appropriate Firestore rules.

The bridge marks its backlog messages with `replay: true`; live messages do not
have that flag. Copy `scripts/touchdesigner-websocket-callbacks.py` into the
WebSocket callbacks DAT and restart the bridge after updating either side.
On connection, the callback clears `latest_text` and resets `shoutout_timer`.
It also creates a `paint_points` Table DAT alongside the callbacks DAT if one
doesn't already exist in that component or its parent. The table is initialized
with `user`, `name`, `color`, `x`, `y`, `end`, and `time` columns; paint points
arrive only while the bridge is connected and receives authorized paint strokes.
Each bridge start begins a new paint session: connecting to it clears saved
paint rows, while reconnecting to the same running bridge preserves them. This
does not clear pixels held separately in a TouchDesigner Feedback TOP; reset
that TOP separately if the paint network accumulates pixels there.
The replay fills `messages` without showing or timing historical shout-outs.
Live messages update `latest_text` and the timer, then clear the text after
badge × 10 seconds (or five seconds for an unmatched badge). A newer live
message replaces the previous one. The `messages` table retains the history,
so visual output should use `latest_text` or be gated by the timer rather than
displaying the last table row directly.

To clear saved output when a TouchDesigner project starts even before its
WebSocket connects, add an Execute DAT with Start enabled and use its `onStart`
callback to clear `latest_text` and initialize `shoutout_timer`.

### Reunion poster archive

The off-season ticket page's Through the years viewer uses the ordered list in
`src/config/reunionPosterArchive.js`. Add new artwork there to extend the
archive. The list also includes the front and back of the 2023 guest pass. The
2027 entry is marked under construction and uses the current interactive poster
overlay and its live festival data without mock names; preserve a year-specific
finished poster or overlay before moving the current festival configuration
forward so older posters remain accurate.

### Off-season livestream schedule

Streams come from `#livestream` events in Google Calendar (see Google Calendar
sync below); `REUNION_FESTIVAL.fallbackStream` in `src/config/festivalConfig.js`
is used when none is upcoming. Set its `startsAt` with the correct UTC offset,
`durationMinutes`, `timeZone` (an IANA time zone such as `America/Regina`),
and the title. The displayed date
and downloadable calendar event use this schedule and the configured Twitch
channel. The event includes display reminders one day and four hours before the
start; calendar apps may handle imported reminders differently.

### Google Calendar sync

Your Google Calendar feeds the site; tag events in the title or description.

- `#gig`: added to the show history on `/medprep/cv` (`src/data/shows.json`).
  Optional public lines in the description: `link: https://...`, `role: ...`,
  `with: ...`. Nothing else from the description is published.
- `#livestream`: the next upcoming one becomes `REUNION_FESTIVAL.nextStream`
  (off-season stream card and its calendar download). Its duration is the
  event length. `fallbackStream` in `src/config/festivalConfig.js` is used when
  none is upcoming.

Set the secret iCal addresses (Settings → Integrate calendar) in `.env`:
`GOOGLE_CALENDAR_ICS_URL` for the FESTIVALL calendar and
`GOOGLE_PERSONAL_CALENDAR_ICS_URL` for your default calendar, where personal
`#gig` events live. Tags work in either calendar. Then run `npm run calendar:sync` and commit
the generated `src/data/shows_calendar.json`, `src/data/shows.json` and
`src/data/livestreams.generated.js`. Keep the secret address out of git.

The `Daily Google Calendar sync` GitHub Action does this every morning (or on
demand from the Actions tab) using the `GOOGLE_CALENDAR_ICS_URL` and
`GOOGLE_PERSONAL_CALENDAR_ICS_URL` repository secrets. When the calendar changed, it commits to `main` and starts the Firebase
Hosting deploy.

### Festivall public calendar

`npm run calendar:publish` (also run by every build) writes
`public/calendar/festivall.ics` from the Reunion, Bash and Bitcoin Block Party
configs plus synced livestreams. Subscribe to
`https://festivall.ca/calendar/festivall.ics` in Google Calendar (Other
calendars → From URL); Google refreshes subscriptions every few hours. The Bash
is left out while its config `date` is `T.B.A`.

### Stripe card payments (Reunion tickets and meals)

Card checkout uses Stripe-hosted Checkout. The Cloud Functions in `functions/`
recompute every amount from the saved order, so browser totals are never trusted.
Card totals add the Stripe fee gross-up (`withCardFee`), which must match in
`src/config/festivalConfig.js` and `functions/reunion-pricing.js`. Update both
together if Stripe's rate changes.

Set these before deploying the functions:

- `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` (Firebase secrets, `firebase functions:secrets:set`).
- `REUNION_PROJECT_ID`: the Reunion Firebase project ID, since participant data lives there.
- `SITE_URL` (optional, defaults to `https://festivall.ca`), used for Checkout return URLs.
- `NOTIFICATIONS_ENABLED` (defaults to `false`). Controls every relay message: Slack and email for orders and wedding save codes. Set it to `true` in production only. While it's `false`, card payments still mark orders paid, wedding saves return a 503 (no code is emailed), and messages are logged instead, so test-mode payments stay quiet.

Grant the functions service account access to the Reunion project (for example,
the Cloud Datastore User role) so the functions can read and write participant
orders.

In the Stripe dashboard, add a webhook endpoint at `https://festivall.ca/api/stripe/webhook`
for the `checkout.session.completed` event, and put its signing secret in `STRIPE_WEBHOOK_SECRET`.

Test locally in Stripe test mode with the Stripe CLI:

```sh
stripe listen --forward-to localhost:5051/festivall-6969/us-central1/stripeWebhook
```

Use the printed `whsec_` value for `STRIPE_WEBHOOK_SECRET` in the local emulator.
Test cards are listed in Stripe's documentation.
