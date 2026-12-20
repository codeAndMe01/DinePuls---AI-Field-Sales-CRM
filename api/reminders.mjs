import { timingSafeEqual } from 'node:crypto';
import runReminders from '../netlify/functions/reminders.mjs';
import { json, wrap, HttpError } from '../netlify/lib/core.mjs';
export const GET = wrap(async request=>{
 const secret=process.env.CRON_SECRET;
 if(!secret||secret.length<32)throw new HttpError(503,'Reminder scheduler is not configured.');
 const supplied=Buffer.from(request.headers.get('authorization')||'');
 const expected=Buffer.from('Bearer '+secret);
 if(supplied.length!==expected.length||!timingSafeEqual(supplied,expected))throw new HttpError(401,'Unauthorized.');
 await runReminders();
 return json({ok:true});
});
