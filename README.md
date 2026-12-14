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

## Das Record show history

The booking portfolio at `/dasrecord/performances` and the MedPrep CV share
[`src/data/shows.json`](./src/data/shows.json). Update curated entries in
[`src/data/shows_manual.json`](./src/data/shows_manual.json), then run
`node scripts/parse-show-history.js --update-existing` to update the checked-in
archive. To rebuild from the original calendar export, place it at
`src/data/show_history.csv` and run the same command without the flag.

The [public show log](<./public/data/Das Record - Show History - Show Log.csv>)
is a separate set-hours ledger. Update its dates, times and running total
when correcting shared gigs. Calendar event length (for example, an all-day
festival) is not the same as logged set hours. The portfolio count comes from
the show archive, not the hours ledger.

### Favicon

[`src/utils/animatedFavicon.js`](src/utils/animatedFavicon.js) cycles eight
32x32 PNG frames from [`public/favicon-frames/`](public/favicon-frames/) every
240 ms so browsers that don't animate GIF favicons can show the animation.
Browser background-tab throttling may affect its timing. With JavaScript
disabled or reduced motion enabled, the original static PNG is used. The web
app manifest keeps its static icon, and the original animated GIF remains at
[`public/festivall_favicon.gif`](public/festivall_favicon.gif).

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

Short Links, Livestream Artist Intake, Festivall Email Desk, and Reunion SMS Desk share the Budget-inspired dark tool
theme in [`src/assets/festivall-admin.css`](src/assets/festivall-admin.css).
Styles and semantic `--admin-*` tokens are contained by `.festivall-admin`, so
public festival pages and the artist-facing intake form retain their own styling.
The tools use a Festivall emblem banner, charcoal panels, baby-blue actions, and
readable mobile controls. Change the shared tokens to evolve the parent
Festivall brand without introducing Reunion-specific styling into these tools.
Budget itself is unchanged.

### Reunion SMS Desk

#### Festivall Email Desk (preview foundation)

The email desk is at `/admin/email-desk` and is limited server-side to the same
single operator as the SMS desk. It supports manually reviewed contacts and
local CSV mapping, per-purpose email consent for artist outreach or promotions,
manual email-wide suppressions, and eligibility previews. Its separate Festivall
Firestore namespace is `email_desk/festivall/{contacts,suppressions,audit}`;
contact IDs are hashes, not anonymization. Phone/SMS consent does not grant email
consent. Imports run in chunks of 50; on failure some rows may already be saved,
so refresh and review before retrying. Suppressions survive reimports.

The backend, `festivallEmailDesk`, has not been deployed. Shared storage defaults
to blocked (`EMAIL_DATA_ACCESS_APPROVED=false`) until Festivall Firestore rules,
IAM and privacy review are verified. The merge-only
[`functions/email-firestore.rules`](functions/email-firestore.rules) is **not**
a complete ruleset; overlapping broad allows must also be restricted and tested.
The same trusted `SMS_DESK_API_ORIGIN` Vite proxy setting routes the email API.
The email desk has no persistent campaign history, unsubscribe link, delivery
worker, rate enforcement or live sending. Do not treat previews as permission
or proof of deliverability. Existing email relay flows do not use these suppressions.

The separate, not-yet-connected IFTTT email adapter in
[`functions/ifttt-email.js`](functions/ifttt-email.js) accepts **plain-text**
message bodies and creates a simple HTML fragment: blank lines become paragraphs,
single line breaks become `<br>`, and HTML characters are escaped. Raw HTML is not
accepted as formatting. Configure the Gmail action body as `{{Value3}}`, and
verify rendering with a message to your own address before using it: IFTTT's
[Gmail action](https://ifttt.com/gmail/actions/send_an_email) states that only
"some HTML" is supported. URLs are plain text and may or may not be linkified by
the email client; campaign unsubscribe links still need implementation. IFTTT
acceptance is not confirmation of delivery. The adapter is not yet exposed by a
deployed endpoint, and the email campaign and opt-out workflows are not implemented.

The mobile-first desk is at `/admin/reunion-sms`, linked from the dashboard for
the single operator UID in [`functions/admin-uids.js`](functions/admin-uids.js).
The browser's route guard is not authorization: every shared-data API verifies
a revocation-checked **Festivall** Firebase token and that exact SMS UID.
Other Reunion admins do not inherit SMS access. Imports, consent changes, saved
campaign reviews, resume, and reply review also require explicit human review
and sign-in within 10 minutes. The desk supports Firebase password reauthentication;
other providers can use the login page. Suppression and emergency pause do not
require a fresh sign-in.

**Saving a campaign never sends.** It freezes the reviewed variants, personalized
recipients, exclusions, pacing, runs, segment counts, and estimates. A
server-generated preview fingerprint detects changed contacts or suppressions
between preview and save.

**Live sending is off by default.** The backend rejects launch, worker claims and
dispatch heartbeats unless the `SMS_LIVE_SENDING_APPROVED=true` Firebase parameter is
deployed. When enabled, the Status tab's **Start sending** (recent sign-in and
explicit review required) turns a saved review into a running sequence. The private
worker then claims one message at a time. It uses SMS Gateway for Android's
documented `POST /messages` endpoint with delivery reports requested. The gateway's
202 response confirms queue acceptance, not carrier delivery; delivery status needs
the gateway webhook to be correlated with campaign recipients. The upstream project
warns that batch sending is not recommended because mobile operators may restrict it.
The backend, not the worker, enforces
quiet hours, the daily message cap, a hard 500 SMS-segment/day cap across sequences
(midnight in America/Regina), the rolling window, per-message delay and the pause
latch. Attempts reserve quota even if the gateway later rejects the message. All
workers share one outstanding claim; another claim is not released until its
report arrives or its lease expires. A final authorization checks current consent,
suppression, sending hours and pause/cancel state before the gateway call. Pause
and **End sequence** stop new releases. An already-authorized or phone-queued
message may still send and cannot be recalled.
Several runs resend to the audience after a gap, rotating variants. The gateway's
send outcome is reported back: if it is unconfirmed (worker or network failure) the
message is never resent automatically, and the sequence pauses for review. Five
consecutive gateway rejections auto-pause it. The emergency pause latch can be
cleared with a recent sign-in. A valid gateway message ID confirms acceptance into
its queue, not delivery; missing/malformed receipts and server errors are treated
as unknown outcomes. Reports are idempotent so retries cannot double-count a send.
Preview estimates cover the first run and do not include other running sequences.
No TELUS daily bulk-SMS allowance has been verified; the defaults are operator
settings, not TELUS-approved limits.

#### Contacts and imports

CSV files are parsed locally with explicit column mapping, delimiter/header and
encoding controls. Nothing is uploaded until import confirmation. Each file can
contain up to 5 MiB / 5,000 contacts; 400+ row lists are supported. Phone validation
uses explicit Canada/US defaults for local numbers and `+` notation for international
numbers. It cannot prove SMS reachability or consent. Quoted commas, multiline
fields, BOMs, Windows-1252 and UTF-16LE files are supported.

Imports use bounded, independently idempotent 50-row chunks. Retry an interrupted
import without changing its mapping; confirmed chunks and row receipts prevent
duplicate writes. Existing names are preserved and conflicts reported. Sources
and tags merge. A withdrawal anywhere in duplicate rows takes precedence.
Changing the import mapping starts a new import identity.

Firebase sources support `participants_20xx`, `applications_2025`, and `orders_2025`.
The current festival and dashboard years may differ; select the intended source.
Nested and legacy phone/name fields are adapted. Existing `sms_consent` is only
accepted as express consent when its opt-in, version, and date are complete and
valid; otherwise review is required. Do not assume the optional participant type
means production records have consent.

Shared data is in the **Reunion** project's
`sms_desk/reunion/{contacts,suppressions,imports,campaigns,inbox,events,audit,system}`.
Phone hashes are document keys, not anonymization; contact and suppression
documents contain phone numbers. Suppressions are year-independent, apply to
future imports, and cannot be cleared through consent review. Unknown contacts
can be stored for review but cannot enter eligible campaigns. Existing express
consent can be documented with its evidence/source and scope; a CSV “yes” alone
does not prove it. See [official CASL consent guidance](https://ised-isde.canada.ca/site/canada-anti-spam-legislation/en/getting-consent-send-email).
Retention/deletion policy, backups, and access to this PII must be reviewed before
production imports.

#### Backend deployment and rules

No deployment or production data migration is performed by building the website.
Deploy the desk functions to **Festivall**, where Hosting rewrites run; the
functions explicitly access Reunion Firestore and Festivall Auth:

```sh
npm ci --prefix functions
npm run build
firebase deploy --only functions:reunionSmsDesk,functions:reunionSmsWorker,hosting --project festivall-6969
```

Set `SMS_REUNION_PROJECT_ID=reunionfestivall` and
`FESTIVALL_AUTH_PROJECT_ID=festivall-6969` for that deployment. The function runtime
identity needs Reunion Firestore access (for example, `roles/datastore.user`) and
Festivall Auth token revocation/user lookup permissions. Confirm the actual
runtime service account and project configuration; do not grant browser users
these IAM roles. These services may incur charges.
The Desk uses `SMS_DESK_SERVICE_ACCOUNT` (default
`sms-desk@festivall-6969.iam.gserviceaccount.com`); its deployed
`roles/datastore.user` and `roles/firebaseauth.viewer` grants apply to the
Reunion database and Festivall Auth users respectively, not just SMS records.
The worker's private invoker is explicitly restricted in code to
`sms-gateway@festivall-6969.iam.gserviceaccount.com`, so redeployment retains
its access. Change that principal in `functions/index.js` if using another worker identity.

**Rules must be checked before uploading contacts.** No deployed Reunion rules
are tracked in this repository. Merge
[`functions/sms-firestore.rules`](functions/sms-firestore.rules) into the existing
Reunion rules, preserving other application's rules. This fragment is not a full
ruleset and must not replace one. Firestore allows a request if **any** matching
rule allows it: remove/restrict overlapping broad allow rules that would expose
`sms_desk`. Verify unauthenticated and browser-authenticated clients cannot
directly read/write any SMS data. Admin SDK access bypasses rules and is governed
by IAM. Emulator/rules verification and production connectivity remain deployment
steps; the unit store tests use a transaction double, not live Firestore.
Shared APIs, worker storage, and inbound webhook persistence default to disabled
in code (`SMS_DATA_ACCESS_APPROVED=false`). The checked-in Festivall deployment
parameter was set to `true` for the private heartbeat after the operator approved
SMS namespace isolation on 2026-12-10; it also applies to the Desk and webhook
when those functions are deployed. **Other Reunion collections remain publicly
readable and writable under the existing rules and need a separate urgent review.**
The gate is a human deployment sign-off, not automatic proof of privacy, consent,
or safe rules. Reassess the rules, IAM and privacy before importing contacts or
deploying additional SMS functions. Live launch additionally requires
`SMS_LIVE_SENDING_APPROVED=true`; dispatch additionally requires
`SMS_WORKER_DISPATCH=true` on the Linux service. Keep both off until a reviewed
test to an operator-controlled number is explicitly planned.

For local UI development, set `SMS_DESK_API_ORIGIN=https://festivall.ca` in your
private environment and restart Vite **after deploying** the backend. Vite
proxies authenticated requests to your shared Hosting origin; it never falls
back to a local contact store or simulated send success. With no backend configured,
shared operations show an explicit error while local CSV parsing remains available.
If the Hosting rewrite is not deployed, set `SMS_DESK_API_ORIGIN` instead to
`https://us-central1-festivall-6969.cloudfunctions.net` to proxy SMS requests
directly to the deployed Desk function without changing the website.

#### Linux server and Tailscale

For a read-only connectivity test before deploying Firebase, install Node 22 and
run `npm ci` on Linux. Create a private environment file containing
`SMS_GATEWAY_URL`, `SMS_GATEWAY_USERNAME`, and `SMS_GATEWAY_PASSWORD` as shown
below, and restrict it to your Linux user (`chmod 600`); no Firebase endpoint or
Google credentials are needed for this check:

```sh
SMS_WORKER_ENV_FILE=/path/to/private-worker.env npm run check-sms-gateway
```

The command only performs the authenticated gateway health GET and never sends
an SMS. `npm run test-email-adapter` runs synthetic email adapter tests without
calling IFTTT or sending email. The email campaign workflow is not yet runnable.

[`scripts/sms-worker.js`](scripts/sms-worker.js) performs authenticated, read-only
gateway health checks by default and never reads contacts. With
`SMS_WORKER_DISPATCH=true` it additionally asks the backend for one released message
at a time and sends only that message through the phone gateway's documented
`POST /messages` endpoint, then reports the outcome. It publishes status through
the IAM-private `reunionSmsWorker` function,
not direct Firestore credentials. Create a dedicated worker service account with
only invocation access to that private function (`roles/run.invoker` on its
underlying second-generation Cloud Run service), not Firestore or project-admin
permissions. Use ADC/workload identity where possible; if a service-account key
is necessary, keep it outside the repository, restrict it to the worker user,
and rotate it.

The Festivall deployment uses `sms-heartbeat@festivall-6969.iam.gserviceaccount.com`
as the **function runtime** with `roles/datastore.user` in the Reunion project
(which grants Firestore access beyond the SMS namespace). The Linux worker uses
the separate `sms-gateway@festivall-6969.iam.gserviceaccount.com` identity, which
has only service-level invocation permission. Firebase deployment may reset the
Cloud Run invoker policy: after each deployment verify the binding and restore it
if needed, without making the service public:

```sh
gcloud run services add-iam-policy-binding reunionsmsworker \
  --project festivall-6969 --region us-central1 \
  --member=serviceAccount:sms-gateway@festivall-6969.iam.gserviceaccount.com \
  --role=roles/run.invoker
```

The worker's identity must be available as ADC on Linux; the IAM binding by itself
does not install credentials there. The function URL below remains the worker's
configured audience even if the deploy command also prints a Cloud Run URL.

Private worker environment, for example `/etc/reunion-sms/worker.env`:

```sh
SMS_GATEWAY_URL=http://100.x.y.z:8080
SMS_GATEWAY_USERNAME=<from Android local gateway>
SMS_GATEWAY_PASSWORD=<from Android local gateway>
SMS_WORKER_ENDPOINT=https://us-central1-festivall-6969.cloudfunctions.net/reunionSmsWorker
GOOGLE_APPLICATION_CREDENTIALS=/etc/reunion-sms/worker-identity.json
```

Replace placeholders locally; never commit or paste credentials. Restrict both
files to the worker user (0600). Launch with
`SMS_WORKER_ENV_FILE=/etc/reunion-sms/worker.env npm run start-sms-worker`, or adapt
[`scripts/reunion-sms-worker.service`](scripts/reunion-sms-worker.service) to the
Linux installation paths/user and enable it with systemd. Node 22 is required.
The worker checks every 30 seconds with a 10-second timeout; the UI labels a
heartbeat older than 90 seconds stale. Backend heartbeat write failure is fatal
so systemd restarts instead of leaving a success-shaped status.

Keep the Android gateway in **local mode** on its stable Tailscale IP/MagicDNS
name, with mobile data/Wi-Fi, Tailscale, and gateway foreground/background operation
verified while travelling. Limit tailnet access to the Linux worker → phone
gateway port. Do not enable public port forwarding, Funnel, or gateway cloud mode.
Tailscale rules do not restrict the phone's normal LAN interface: audit LAN exposure
as well. The gateway needs power and appropriate Android battery/background
settings. The Linux server stays on independently of laptops; gateway availability
still depends on the phone service being started.

#### Private inbound STOP handling

Set a strong, unique `SMS_WEBHOOK_SIGNING_KEY` in Festivall Secret Manager, configure
the same signing key in Android **local-mode** webhook settings and in a private
Linux file readable by the inbound service, and set
`SMS_GATEWAY_DEVICE_ID` in the ignored `functions/.env` file on the deployment
machine to the gateway's actual local device identifier. The webhook rejects
events when it is unset. Deploy `functions:reunionSmsWebhook` separately after
creating its secret. Run `scripts/sms-inbound.js` as an always-on Linux service,
with `SMS_GATEWAY_DEVICE_ID` and `SMS_WEBHOOK_SIGNING_KEY_FILE` set. It listens
only on loopback port 18991. Publish its `/sms-inbound` path via HTTPS on the
tailnet, and register the phone's `sms:received` webhook to that private URL.
Do not register the phone directly to the Firebase endpoint.

The webhook runs as `SMS_WEBHOOK_SERVICE_ACCOUNT` (default
`sms-webhook@festivall-6969.iam.gserviceaccount.com`). Its identity requires
access to the signing secret and Reunion Firestore. The deployed
`roles/datastore.user` grant applies to the whole Reunion database, not just SMS.

The Linux filter verifies the gateway's HMAC-SHA256 over **raw body + timestamp**
and inspects messages in memory. It discards non-STOP messages without forwarding
or saving them. Only normalized STOP information is sent to Firebase. The Firebase
receiver independently checks the signature and device, ignores other events, and
persists suppressions before acknowledgment. If forwarding fails, Linux returns an
error so the gateway can retry. A separate worker heartbeat does not prove that the
inbound filter is healthy; verify the filter and gateway webhook before sending.
STOP acknowledgments are **not sent** in this release. Do not substitute
a third-party webhook inspection service with real contact data.

#### #keyword auto-replies

With `SMS_KEYWORD_REPLIES=true`, the same Linux filter answers inbound `#keywords`
directly through the phone gateway (using `SMS_GATEWAY_URL`/`USERNAME`/`PASSWORD`).
Message text still never leaves Linux. Supported keywords: `#nextevent`,
`#livestream` and `#help`. A message made of only an unknown tag gets the help list,
and tags inside ordinary sentences are ignored. Add new commands in
`defaultCommands` in [`scripts/sms-keywords.js`](scripts/sms-keywords.js).

Event details come from [`scripts/sms-events.js`](scripts/sms-events.js). Reunion
and Bitcoin Block Party details come from their `src/config` files, and The Bash
from `src/config/theBashConfig.js` once it is present (dates shown as `T.B.A` are
left out of `#nextevent`). Upcoming livestreams are read from Festivall's public
`livestream_intakes` Firestore collection with `VITE_APP_FESTIVALL_PROJECT_ID` and
`VITE_APP_FESTIVALL_API_KEY`, loaded from `FESTIVALL_ENV_FILE`.

Replies are rate limited in memory: `SMS_KEYWORD_MAX_PER_NUMBER_HOUR` (default 3)
and `SMS_KEYWORD_MAX_TOTAL_HOUR` (default 30). Gateway retries of the same message
are answered only once. Numbers that text STOP to this filter are recorded as SHA-256
hashes in `SMS_STOP_LEDGER_FILE`. A later keyword from a recorded number still gets an
answer, with a playful "still opted out" note instead of the opt-out footer. STOPs
recorded only in the SMS Desk are not in this ledger. See
[`scripts/reunion-sms-inbound.service`](scripts/reunion-sms-inbound.service) for the
service configuration.

#### Live-send prerequisites and limitations

TELUS permission and actual message/segment limits are unverified. Unlimited
consumer texting is not authorization for automated campaigns. The inspected
Android gateway README cautions against bulk sending. Pacing defaults are only
preview defaults, not carrier recommendations. Estimates account for chosen
min/max delays, rolling message/segment windows, selected days/hours, and campaign
and contact IANA time zones. They assume no competing traffic, retries or phone
outages; they are not promised completion times.

Before implementing live dispatch: verify TELUS terms, deployed rules/IAM, consent
evidence, required sender identification, retention, and legacy SMS pathways.
Existing browser relay calls are unchanged and do **not** enforce the new desk's
suppressions; migrate them before claiming organization-wide opt-out handling.
Install a phone-side guard that rechecks local STOP and fresh backend permission
immediately before modem transmission, failing closed offline. The current gateway
does not provide that shared-consent check; a backend-only check leaves a race.
The future dispatcher must also enforce one recipient in flight, transactional
leases, stable gateway IDs, status reconciliation before ambiguous retries,
bounded backoff, shared SIM quotas across campaigns/replies, and operator-reviewed
resume after outages. Never expose expedited priorities that bypass limits.
Pause/cancel cannot recall an SMS already handed to the modem.

Focused validation:

```sh
npm run test-sms
npm run test-sms-ui
npm run type-check
npm run build-only
```

The isolated browser test uses synthetic contacts and mocked authentication/API
responses; no credentials, real contacts, Firebase writes, or SMS are involved.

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

### Livestream artist intake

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

Update `REUNION_FESTIVAL.nextStream` in `src/config/festivalConfig.js` for each
stream. Set `startsAt` with the correct UTC offset, `durationMinutes`, `timeZone`
(an IANA time zone such as `America/Regina`), and the title. The displayed date
and downloadable calendar event use this schedule and the configured Twitch
channel. The event includes display reminders one day and four hours before the
start; calendar apps may handle imported reminders differently.
