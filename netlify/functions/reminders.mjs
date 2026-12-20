import webpush from 'web-push';
import {env,quote} from '../lib/core.mjs';
import {airtable,find,leadsTable,devicesTable} from '../lib/airtable.mjs';
export const config={schedule:'*/5 * * * *'};
export default async ()=>{
 webpush.setVapidDetails(env('VAPID_SUBJECT'),env('VAPID_PUBLIC_KEY'),env('VAPID_PRIVATE_KEY'));
 const now=new Date().toISOString();
 const formula="AND({Reminder Status}='Pending',{Follow Up At}!='',IS_BEFORE({Follow Up At},DATETIME_PARSE("+quote(now)+")))";
 const rows=(await airtable(leadsTable(),{query:{filterByFormula:formula,maxRecords:12,'sort[0][field]':'Follow Up At','sort[0][direction]':'asc'}})).records;
 const update=(id,fields)=>airtable(leadsTable(),{method:'PATCH',id,data:{fields}});
 const devices=new Map();
 for(const row of rows){
  try{
   const f=row.fields;
   const key=f['Device ID'];if(!devices.has(key))devices.set(key,await find(devicesTable(),'{Device ID}='+quote(key)));
   const device=devices.get(key);
   if(!device?.fields?.Subscription){await update(row.id,{'Reminder Status':'No subscription'});continue}
   try{await webpush.sendNotification(JSON.parse(device.fields.Subscription),JSON.stringify({body:'Follow up today — '+f['Business Name'],tag:'lead-'+row.id}),{TTL:86400,timeout:5000});}
   catch(e){
    if([404,410].includes(e.statusCode)){await update(row.id,{'Reminder Status':'Expired'});continue}
    console.error('Push failed',e.statusCode||e.name);continue;
   }
   await update(row.id,{'Reminder Status':'Sent','Reminder Sent At':new Date().toISOString()});
  }catch(e){console.error('Reminder processing failed',e.name)}
 }
 return new Response('OK');
};
