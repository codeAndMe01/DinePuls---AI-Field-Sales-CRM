# Fieldvoice — AI Voice-to-CRM PWA

A mobile-first field sales capture tool: hold to record a Hindi/Hinglish/English visit, review the Gemini-extracted lead, save it to Airtable and receive a follow-up notification. Built with React, TypeScript, Tailwind CSS, Netlify Functions, IndexedDB and Web Push.

## What is included

- Large hold-to-speak microphone, 45-second recording limit, permission feedback, WAV encoding, manual entry and editable confirmation.
- Gemini structured extraction (business, area, owner, phone, interest, timeline, notes). Unknown information is not intentionally fabricated; the agent must review.
- Airtable writes with normalized Indian phone duplicate check, café + area matching, existing-record confirmation and append-only visit notes, and Request ID upsert for retry safety.
- Offline app shell, saved audio/active form, multiple queued offline leads; agents explicitly reopen each queued lead and sync when online.
- Follow-up date/time in the device timezone, stored in UTC; defaults to 9 AM local time (today after 9 AM defaults to 15 minutes from now). Custom dates are entered by the agent.
- Push subscription management and scheduled Netlify function every five minutes. Notifications are best-effort, not exact alarms.
- Workspace access code, HttpOnly signed session cookie, same-origin POST validation and per-IP rate-limit rules. No Gemini or Airtable key in the frontend.

## Existing deployment upgrade (v2)

Keep your existing Netlify site and Airtable base; do not create a new base. The existing client_leads schema is supported, including Name, Company and Phone Number aliases. If the table is selected by Airtable table ID, compatibility is enabled by default; set AIRTABLE_LEGACY_FIELDS=false for the standard Leads schema or true to explicitly enable legacy aliases. No new fields or tables are required. The seven agent-facing fields are Business Name, Area, Contact / role (stored in Owner Name), Phone, Interested, Follow-up, and Notes. Airtable record IDs are stable café IDs. System columns are not agent-facing; hide them in the CRM view if desired. The phone or normalized café+area match is checked before creation. On confirmation, only stated contact/phone/interest/follow-up changes are written and dated new notes are appended. Different branches sharing a number require review. Older duplicate rows already in Airtable are not automatically merged.

To deploy this source to the same site, run `npm ci`, `npx netlify-cli login`, `npx netlify-cli link` (select your existing Netlify site), then `npx netlify-cli deploy --build --prod`. Existing Netlify environment variables remain in place. Do not upload dist alone; it excludes the functions.

## 1. Set up Airtable (new installations only)

Create a base with exactly two tables, **Leads** and **Devices**. Use the exact field names and types below. Both primary fields should be single-line text (not formula/autonumber). You can change table names using environment variables.

### Leads

| Field | Airtable type |
|---|---|
| Request ID (primary) | Single line text |
| Device ID | Single line text |
| Business Name | Single line text |
| Area | Single line text |
| Owner Name | Single line text |
| Phone | Single line text |
| Normalized Phone | Single line text |
| Interested | Single select: Yes, No, Unknown |
| Timeline | Single select: Today, Tomorrow, Custom, None |
| Notes | Long text |
| Follow Up At | Date, include time |
| Reminder Status | Single select: None, Pending, Sent, No subscription, Expired |
| Reminder Sent At | Date, include time |
| Created | Created time |

For the **Devices** table:

| Field | Airtable type |
|---|---|
| Device ID (primary) | Single line text |
| Subscription | Long text |

Create an Airtable personal access token at https://airtable.com/create/tokens. Grant only `data.records:read` and `data.records:write` for this base. Get the base ID (starts with `app`) from https://airtable.com/developers/web/api or your base URL.

## 2. Set up Gemini and Web Push

Create a Gemini API key at https://aistudio.google.com/apikey. Ensure your project has access to an audio-capable Flash model. The default is `gemini-3.5-flash-lite`; override GEMINI_MODEL if your account requires another compatible model. The code uses the Gemini generateContent REST endpoint.

Install dependencies using Node.js 22:

```sh
npm ci
npx web-push generate-vapid-keys
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Copy the generated VAPID public and private keys to the server environment. Use the last command to generate SESSION_SECRET. Choose a strong, random APP_ACCESS_CODE and share it only with your field team. Use an email you administer for VAPID_SUBJECT.

## 3. Run locally

Copy `.env.example` to `.env` and fill every value. Do not commit this file.

```sh
npm ci
npx netlify-cli dev
```

Open http://localhost:8888. Vite alone (`npm run dev`) previews the interface, but does not serve backend APIs. Microphone works on localhost/HTTPS. For testing on a physical phone use a deployed HTTPS site, not a non-secure LAN URL. Service worker registration is intentionally production-build only.

## 4. Deploy to Netlify

1. Extract the ZIP and push this project's contents (including hidden files, except .env) into a new Git repository.
2. In Netlify choose **Add new site → Import an existing project** and connect that repo. Do not use static drag-and-drop: it will omit the functions and scheduled worker.
3. Build command: `npm run build`. Publish directory: `dist`. Functions: `netlify/functions`. These are already in netlify.toml.
4. In Site configuration → Environment variables create the following variables with Functions scope (or all scopes if the account does not offer scope selection).

| Name | Value |
|---|---|
| GEMINI_API_KEY | Your Gemini key |
| GEMINI_MODEL | gemini-3.5-flash-lite |
| AIRTABLE_TOKEN | Airtable personal access token |
| AIRTABLE_BASE_ID | app… |
| AIRTABLE_LEADS_TABLE | Leads |
| AIRTABLE_DEVICES_TABLE | Devices |
| APP_ACCESS_CODE | Strong random shared access code |
| SESSION_SECRET | Random 32+ character secret |
| VAPID_PUBLIC_KEY | Generated public key |
| VAPID_PRIVATE_KEY | Generated private key |
| VAPID_SUBJECT | mailto:your-real-email@example.com |

5. Deploy. Verify functions session, parse, leads, push and reminders in the Netlify functions panel. Scheduled functions execute on published production deployments; verify the reminders function schedule. Do not expose any secret with a VITE_ prefix.
6. Open the HTTPS URL on your phone. Settings → Unlock workspace. Android: install from browser menu. iPhone: Safari → Share → Add to Home Screen, then open the installed app. Enable Follow-up reminders in Settings before saving leads with reminders.

CLI alternative: run `npx netlify-cli init`, configure env variables in Netlify UI, then `npx netlify-cli deploy --build --prod`.

## 5. Acceptance checklist (real credentials required)

- Unlock with the correct access code; ensure incorrect codes are rejected.
- Hold to speak: “Vikas Nagar Sector 8 mein Gatherings Café, owner Ankit, phone 9988776655, interested hain, kal follow-up karna hai.” First microphone permission may require granting then holding again.
- Confirm and correct the extracted fields; select a follow-up time. Save. Check Airtable.
- Repeat with the same phone or café + area, verify the existing record warning. Confirm Update existing lead, then verify the same row contains dated new notes and preserves unstated fields. Conflicting matches are blocked.
- Disconnect internet, create a manual lead, tap Keep offline draft. Reload, open queue from the home screen, reconnect and save. To retry offline recorded audio, reopen the active draft and tap Extract.
- Enable push, create a lead with follow-up 5–10 minutes in the future, close the PWA, check device notification and Airtable Reminder Status. Verify scheduler logs if delivery fails.
- Repeat on actual Android Chrome and iOS installed PWA before rollout.

## Architecture

```
React PWA / Service Worker / IndexedDB
            │ same-origin HTTPS
            ├─ /api/session → signed device session
            ├─ /api/parse   → Gemini Flash → structured JSON
            ├─ /api/leads   → Airtable Leads (dedupe + upsert)
            └─ /api/push    → Airtable Devices (push subscription)

Netlify scheduled function (*/5 minutes, UTC)
            └─ due leads → matching device → VAPID Web Push → notification
```

## Testing

```sh
npm test              # mocked upstream APIs, auth, validation, duplicate and push URL tests
npm run build         # TypeScript + Vite production build
npx playwright install chromium
npm run test:browser  # mobile-size Chromium, fake microphone, mocked APIs, offline workflow
```

On Linux with system Chromium you can set CHROMIUM_PATH to its executable.

## Operational limits and security notes

- This is a small-team MVP, not enterprise identity management. It uses a shared access code and a 30-day per-browser session; history and reminders are device-scoped. Clearing cookies or expiry can orphan prior device identity. Deploy SSO/individual agent accounts and durable identity before a wider rollout; rotate secrets and revoke stale subscriptions as needed.
- Drafts (including voice and lead contact data) use IndexedDB, not encrypted at rest by the app. They can be lost on clearing site data, private browsing or device storage eviction. Use trusted devices, screen locks, and obtain consent for collecting/processing lead information. Audio is sent to Gemini only when extracting and removed locally after successful extraction/save.
- Duplicate detection is best effort: overlapping saves with different request IDs may race. Identical request ID retries are upserted. Airtable is not a transactional unique-index database.
- Reminder scheduling currently processes up to 12 due records per invocation. Delivery can be delayed by scheduler, rate limits, browser/OS or network. No subscription/expired subscription leads are marked accordingly and need manual requeue by changing Reminder Status to Pending in Airtable after restoring push permission. A successful send followed by a failed Airtable update can cause repeat delivery; notification tags mitigate display duplication. Do not rely on notifications for critical deadlines.
- Keep the VAPID keys stable. Notification body includes business name and may appear on the lock screen. Push requires browser permission and a compatible push service.
- Drafts sync on explicit action (not automatic background upload); this preserves human review and duplicate resolution. Live third-party API, Netlify cloud scheduler, Android/iOS hardware and push delivery require your own deployment tests.
- For production scale, add account-based auth, tenant isolation, audited CRM updates, job queue with transactional idempotency, monitoring, and quotas. Configure billing alerts and least-privilege tokens.
- Costs depend on Gemini, Airtable and Netlify usage/plan; no third-party account or paid service has been provisioned.

References: [Gemini Flash model](https://ai.google.dev/gemini-api/docs/models/gemini-3.8-flash), [Gemini audio](https://ai.google.dev/gemini-api/docs/audio), [Airtable API](https://airtable.com/developers/web/api), [Netlify scheduled functions](https://docs.netlify.com/build/functions/scheduled-functions/), [Netlify rate limits](https://docs.netlify.com/manage/security/secure-access-to-sites/rate-limiting/).

### v2.1 — Git-based deployment and extraction recovery

The live v2 deployment showed Gemini requests failing at the application's 23-second timeout. The parse function now allows up to 48 seconds within Netlify's 60-second synchronous function limit and surfaces timeout, quota, and credential errors. The client waits up to 55 seconds. An unprocessed voice note remains in IndexedDB and can be queued while starting a new recording. The capture screen displays the speaking pattern and the footer shows v2.1. Online navigation fetches the current app shell, with the existing cached shell available offline.

For ongoing deployment, connect the **existing** Netlify project to the correct private GitHub repository and its production branch. Use the repository root, build command `npm run build`, publish directory `dist`, functions directory `netlify/functions`, Node 22 (all specified in `netlify.toml`). Keep the site's existing server environment variables; do not commit real API keys or a .env file. Verify the production deploy commit and retry the stored voice note after deploying.

## Vercel deployment (v2.2)

This repository also supports Vercel: import the same GitHub repository, use Vite, repository root, npm run build and dist. Native Web Request/Response API endpoints are in api/. The original Netlify functions remain available. Add all existing environment variables from .env.example (server only), and CRON_SECRET (a unique random 32+ character string). Redeploy after changing variables. GET /api/health reports configuration readiness without returning any credentials; it does not test upstream credentials. Use the APP_ACCESS_CODE to unlock once per browser session. Do not commit real secrets.

Vercel Hobby cron runs only daily, so the default reminder job is run once per day, around 09:30–10:29 IST. Timely closed-app follow-up requires a plan or trusted external cron that calls GET /api/reminders with Authorization: Bearer CRON_SECRET at the required interval. Existing Netlify five-minute scheduling is unchanged. For commercial use, verify the Vercel plan terms before rollout. Vercel does not use the Netlify rate-limit routing configuration; configure Vercel firewall rate limits for session and parse before wider rollout.

## v2.3 agent experience

Team owners set APP_ACCESS_CODE in their hosting environment; agents use that code once per phone and never enter Airtable or Gemini credentials. The dedicated sign-in screen includes a short explanation. Review the four natural questions: café/location, person/mobile, discussion and interest, then optional next contact date. "Back to recording" keeps the visit in saved drafts without a native browser confirmation; deliberate deletion is separately confirmed inside the app. Visits history offers "New visit" for returning cafés. Repeated café/area or phone matches still append to the existing CRM record.

## v2.4: record once, review once

Recording release automatically calls Gemini once and opens the editable form on success. If the call fails, the recording is retained with a distinct recovery screen (retry, manual entry, or keep draft). WebM/OGG audio uploads directly; other browser formats convert to WAV. For faster extraction, use `GEMINI_MODEL=gemini-3.5-flash-lite` if supported by the Google project; an existing environment override is respected. Missing Gemini/Airtable configuration has a specific message. For a Vercel deployment, check `/api/health` and set missing variables for the deployment environment, then redeploy. Actual latency depends on Google and network conditions.
