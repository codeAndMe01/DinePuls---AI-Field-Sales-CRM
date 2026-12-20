# V2 verification
- TypeScript / Vite production build: PASS.
- Node unit and integration tests (mocked Gemini, mocked Airtable, mocked push): 10/10 pass, including repeat café/phone, no bypass, replay, conflict, append-only notes, preserving unspecified fields, legacy Name/Company/Phone Number aliases, and phone-only revisit.
- Playwright mobile scenarios updated for the existing lead confirmation and offline draft flow. Browser launch was blocked by the execution environment's missing Chromium binary; mobile end-to-end tests were not completed for v2.
- Live Netlify deployment, physical Android/iOS, production Gemini/Airtable and push delivery have not been verified for v2. Existing env variables are not included in this package.
- Airtable lookup and write are not transactional: simultaneous writes from different devices can still race. Existing duplicates are not automatically merged. 

## v2.1 update
- Confirmed live v2 parse timeout: Netlify logs reported TimeoutError at 23,034 ms.
- 11/11 Node tests passed, including new timeout and quota error tests; TypeScript/Vite build passed.
- Live v2.1 deployment and end-to-end extraction not yet verified. Git remote is required.
