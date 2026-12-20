import test from 'node:test';
import assert from 'node:assert/strict';
import {authenticate,login,normalizePhone,validateLead,quote,sanitizeLead,leadFields} from '../netlify/lib/core.mjs';
import session from '../netlify/functions/session.mjs';
import parse from '../netlify/functions/parse.mjs';
import leads from '../netlify/functions/leads.mjs';
import {validSubscription} from '../netlify/functions/push.mjs';
process.env.SESSION_SECRET='a'.repeat(48);
process.env.APP_ACCESS_CODE='test-long-passphrase';
process.env.AIRTABLE_TOKEN='mock';
process.env.AIRTABLE_BASE_ID='appMock';
process.env.GEMINI_API_KEY='mock';
const origin='https://example.com';
const post=(path,data,cookie='',o=origin)=>new Request(origin+'/api/'+path,{method:'POST',headers:{'Content-Type':'application/json',Origin:o,Cookie:cookie},body:JSON.stringify(data)});
const {cookie}=login(post('session',{}),process.env.APP_ACCESS_CODE);
const sessionCookie=cookie.split(';')[0];
const device=authenticate(new Request(origin,{headers:{Cookie:sessionCookie}}));
const requestId='f6c93512-e275-4140-8a47-6276a085b931';
const lead={business:'Gatherings Café',area:'Vikas Nagar',owner:'Ankit',phone:'+91 9988776655',interested:'Yes',timeline:'Tomorrow',followUpAt:'2027-01-01T03:30:00.000Z',notes:''};
test('Indian phone normalization and unknown fields',()=>{assert.equal(normalizePhone(lead.phone),'9988776655');assert.equal(normalizePhone('91 9988776655'),'9988776655');assert.equal(normalizePhone('98XX'),'');assert.equal(sanitizeLead({interested:'maybe'}).interested,'Unknown')});
test('required lead fields and valid follow-up',()=>{assert.throws(()=>validateLead({}));assert.throws(()=>validateLead({...lead,phone:'98XX'}));assert.throws(()=>validateLead({...lead,followUpAt:'invalid'}));assert.equal(leadFields(validateLead(lead),requestId,device)['Reminder Status'],'Pending');assert.equal(validateLead({...lead,timeline:'None'}).followUpAt,'')});
test('formula escaping',()=>assert.equal(quote("O'Brien"),"'O\\'Brien'"));
test('auth: wrong code, CSRF, valid session and tampering',async()=>{assert.equal((await session(post('session',{code:'bad'}))).status,401);assert.equal((await session(post('session',{code:process.env.APP_ACCESS_CODE},'','https://evil.example'))).status,403);const r=await session(post('session',{code:process.env.APP_ACCESS_CODE}));assert.equal(r.status,200);assert.match(r.headers.get('set-cookie'),/HttpOnly/);assert.throws(()=>authenticate(new Request(origin,{headers:{Cookie:sessionCookie+'x'}})))});
test('Gemini parsing uses server-only key and sanitized result',async()=>{const original=globalThis.fetch;try{globalThis.fetch=async(url,opts)=>{assert.match(url,/generateContent$/);assert.equal(opts.headers['x-goog-api-key'],'mock');const req=JSON.parse(opts.body);assert.equal(req.contents[0].parts[0].inlineData.mimeType,'audio/wav');return Response.json({candidates:[{content:{parts:[{text:JSON.stringify(lead)}]}}]})};const r=await parse(post('parse',{audio:'A'.repeat(44),mimeType:'audio/wav'},sessionCookie));assert.equal(r.status,200);assert.equal((await r.json()).lead.business,lead.business);assert.equal((await parse(post('parse',{audio:'invalid',mimeType:'text/plain'},sessionCookie))).status,400)}finally{globalThis.fetch=original}});
test('CRM creates once, detects repeat café or phone and appends notes without erasing fields',async()=>{
 const original=globalThis.fetch;let row=null,creates=0,updates=0;
 const secondId='f6c93512-e275-4140-8a47-6276a085b932',firstVisit='2026-12-20T10:00:00Z',secondVisit='2026-12-21T10:00:00Z';
 try{
 globalThis.fetch=async(url,opts)=>{const u=new URL(url),formula=u.searchParams.get('filterByFormula')||'';
 if(opts.method==='PATCH'){const payload=JSON.parse(opts.body);if(payload.records){creates++;row={id:'recNew',fields:payload.records[0].fields};return Response.json({records:[row]})}updates++;assert.equal(u.pathname.split('/').pop(),'recNew');row.fields={...row.fields,...payload.fields};return Response.json(row)}
 if(formula.includes('Request ID'))return Response.json({records:row&&formula.includes(row.fields['Request ID'])?[row]:[]});
 assert.match(formula,/Business Name/);assert.match(formula,/Area/);return Response.json({records:row?[row]:[]});
 };
 const send=(data)=>leads(post('leads',data,sessionCookie));
 assert.equal((await send({requestId,lead:{...lead,notes:'First visit'},visitAt:firstVisit})).status,201);
 const followUp=row.fields['Follow Up At'];
 const revisit={requestId:secondId,lead:{...lead,owner:'',phone:'',interested:'Unknown',timeline:'None',followUpAt:'',notes:'Demo requested'},visitAt:secondVisit};
 const duplicate=await send(revisit);assert.equal(duplicate.status,409);assert.equal((await duplicate.json()).existing.id,'recNew');
 assert.equal((await send({...revisit,allowDuplicate:true})).status,409);
 assert.equal((await (await send({...revisit,confirmExistingId:'recNew'})).json()).updated,true);
 assert.equal(row.fields['Owner Name'],'Ankit');assert.equal(row.fields.Phone,lead.phone);assert.equal(row.fields.Interested,'Yes');assert.equal(row.fields['Follow Up At'],followUp);
 assert.match(row.fields.Notes,/First visit/);assert.match(row.fields.Notes,/Demo requested/);
 assert.equal((await (await send(revisit)).json()).replayed,true);
 assert.equal(creates,1);assert.equal(updates,1);
 }finally{globalThis.fetch=original}
});
test('CRM blocks conflicting matches, including old override',async()=>{const original=globalThis.fetch;try{globalThis.fetch=async(url,opts)=>{assert.equal(opts.method,'GET');const formula=new URL(url).searchParams.get('filterByFormula')||'';return Response.json({records:formula.includes('Request ID')?[]:[{id:'rec1'},{id:'rec2'}]})};const r=await leads(post('leads',{requestId,lead,allowDuplicate:true},sessionCookie));assert.equal(r.status,409);assert.equal((await r.json()).conflict,true)}finally{globalThis.fetch=original}});
test('push URL validation rejects non-push URLs and private targets',()=>{const s={endpoint:'https://fcm.googleapis.com/fcm/send/example',keys:{p256dh:'a'.repeat(87),auth:'b'.repeat(22)}};assert.equal(validSubscription(s),true);assert.equal(validSubscription({...s,endpoint:'https://127.0.0.1/'}),false);assert.equal(validSubscription({...s,endpoint:'https://fcm.googleapis.com.evil.test/'}),false)});
test('scheduled reminders find due leads and mark delivery',async()=>{
 const {default:reminders,config}=await import('../netlify/functions/reminders.mjs');
 const {default:webpush}=await import('web-push');const original=globalThis.fetch,oldSet=webpush.setVapidDetails,oldSend=webpush.sendNotification;
 process.env.VAPID_PUBLIC_KEY='mock';process.env.VAPID_PRIVATE_KEY='mock';process.env.VAPID_SUBJECT='mailto:test@example.com';
 let sent=false,marked=false;
 try{
 webpush.setVapidDetails=()=>{};
 webpush.sendNotification=async(s,p)=>{assert.equal(s.endpoint,'https://fcm.googleapis.com/example');assert.match(JSON.parse(p).body,/Gatherings Café/);sent=true;};
 globalThis.fetch=async(url,opts)=>{
 const u=new URL(url);if(opts.method==='PATCH'){assert.equal(JSON.parse(opts.body).fields['Reminder Status'],'Sent');marked=true;return Response.json({id:'recDue'})}
 if(u.pathname.endsWith('/Leads')){assert.match(u.searchParams.get('filterByFormula'),/Pending/);return Response.json({records:[{id:'recDue',fields:{'Device ID':device,'Business Name':'Gatherings Café'}}]})}
 if(u.pathname.endsWith('/Devices'))return Response.json({records:[{id:'recDevice',fields:{Subscription:JSON.stringify({endpoint:'https://fcm.googleapis.com/example'})}}]});
 throw Error('unexpected request');
 };
 assert.equal(config.schedule,'*/5 * * * *');assert.equal((await reminders()).status,200);assert.equal(sent&&marked,true);
 }finally{globalThis.fetch=original;webpush.setVapidDetails=oldSet;webpush.sendNotification=oldSend;}
});
test('existing Airtable schema: phone-only revisit fills aliases and preserves prior identity',async()=>{
 const original=globalThis.fetch,oldTable=process.env.AIRTABLE_LEADS_TABLE;process.env.AIRTABLE_LEADS_TABLE='tblMockLegacy';
 const record={id:'recLegacy',fields:{'Business Name':'Sample Café',Area:'Vikas Nagar',Phone:'9988776655','Normalized Phone':'9988776655','Owner Name':'Asha (manager)',Notes:'Earlier meeting'}};
 try{
 globalThis.fetch=async(url,opts)=>{if(opts.method==='PATCH'){const {fields}=JSON.parse(opts.body);assert.equal(fields.Name,'Sample Café');assert.equal(fields.Company,'Sample Café');assert.equal(fields['Phone Number'],'9988776655');assert.equal(fields['Owner Name'],undefined);assert.match(fields.Notes,/Earlier meeting/);assert.match(fields.Notes,/Pricing shared/);return Response.json({id:record.id})}
 const formula=new URL(url).searchParams.get('filterByFormula');return Response.json({records:formula.includes('Request ID')?[]:[record]})};
 const payload={requestId,lead:{phone:'9988776655',notes:'Pricing shared'},visitAt:'2026-12-20T11:00:00Z'};
 const first=await leads(post('leads',payload,sessionCookie));assert.equal(first.status,409);assert.equal((await first.json()).existing.business,'Sample Café');
 assert.equal((await leads(post('leads',{...payload,confirmExistingId:record.id},sessionCookie))).status,200);
 }finally{globalThis.fetch=original;if(oldTable===undefined)delete process.env.AIRTABLE_LEADS_TABLE;else process.env.AIRTABLE_LEADS_TABLE=oldTable}
});

test('Gemini timeout and quota return actionable errors without losing draft',async()=>{
 const previous=globalThis.fetch;const audio={audio:'A'.repeat(44),mimeType:'audio/wav'};
 try{
  globalThis.fetch=async()=>{throw new DOMException('timeout','TimeoutError')};
  const timeout=await parse(post('parse',audio,sessionCookie));assert.equal(timeout.status,504);assert.match((await timeout.json()).error,/recording is saved/i);
  globalThis.fetch=async()=>new Response('',{status:429});
  const quota=await parse(post('parse',audio,sessionCookie));assert.equal(quota.status,429);assert.match((await quota.json()).error,/quota/i);
 }finally{globalThis.fetch=previous}
});

test('Vercel web routes: session/login, health, and cron authorization',async()=>{
 const sessionApi=await import('../api/session.mjs');const health=await import('../api/health.mjs');const cron=await import('../api/reminders.mjs');
 assert.equal((await sessionApi.GET(new Request(origin+'/api/session'))).status,401);
 const res=await sessionApi.POST(post('session',{code:process.env.APP_ACCESS_CODE}));
 assert.equal(res.status,200);assert.match(res.headers.get('set-cookie'),/HttpOnly/);
 const info=await (await health.GET()).json();assert.equal(info.ready,true);assert.equal(info.platform,'vercel');assert.equal(JSON.stringify(info).includes(process.env.APP_ACCESS_CODE),false);
 const old=process.env.CRON_SECRET;process.env.CRON_SECRET='x'.repeat(40);
 try{assert.equal((await cron.GET(new Request(origin+'/api/reminders'))).status,401)}finally{if(old===undefined)delete process.env.CRON_SECRET;else process.env.CRON_SECRET=old}
});

test('missing Gemini configuration is identified without an upstream request',async()=>{
 const previous=process.env.GEMINI_API_KEY,fetcher=globalThis.fetch;delete process.env.GEMINI_API_KEY;
 try{
  globalThis.fetch=async()=>{assert.fail('No request should be sent without credentials')};
  const r=await parse(post('parse',{audio:'A'.repeat(44),mimeType:'audio/webm'},sessionCookie));
  assert.equal(r.status,503);assert.match((await r.json()).error,/GEMINI_API_KEY/);
 }finally{process.env.GEMINI_API_KEY=previous;globalThis.fetch=fetcher}
});
test('compressed audio and low-latency model configuration; rejects completely empty extraction',async()=>{
 const original=globalThis.fetch,old=process.env.GEMINI_MODEL;process.env.GEMINI_MODEL='gemini-3.5-flash-lite';
 try{
  globalThis.fetch=async(url,opts)=>{
   assert.match(url,/gemini-3.5-flash-lite:generateContent$/);
   const req=JSON.parse(opts.body);assert.equal(req.contents[0].parts[0].inlineData.mimeType,'audio/webm');
   assert.equal(req.generationConfig.thinkingConfig.thinkingLevel,'MINIMAL');
   return Response.json({candidates:[{content:{parts:[{text:'{}'}]}}]});
  };
  const r=await parse(post('parse',{audio:'A'.repeat(44),mimeType:'audio/webm'},sessionCookie));
  assert.equal(r.status,502);assert.match((await r.json()).error,/recording is saved/i);
 }finally{globalThis.fetch=original;if(old===undefined)delete process.env.GEMINI_MODEL;else process.env.GEMINI_MODEL=old}
});
