import {json} from '../netlify/lib/core.mjs';
export function GET(){
 const has=(...names)=>names.every(name=>Boolean(process.env[name]));
 const checks={auth:has('APP_ACCESS_CODE','SESSION_SECRET')&&process.env.SESSION_SECRET.length>=32,gemini:has('GEMINI_API_KEY'),airtable:has('AIRTABLE_TOKEN','AIRTABLE_BASE_ID'),push:has('VAPID_PUBLIC_KEY','VAPID_PRIVATE_KEY','VAPID_SUBJECT'),scheduler:has('CRON_SECRET')&&process.env.CRON_SECRET.length>=32};
 return json({version:'2.2',platform:'vercel',ready:checks.auth&&checks.gemini&&checks.airtable,checks});
}
