import {wrap,json,method,body,authenticate,env,HttpError,quote} from '../lib/core.mjs';
import {find,upsert,airtable,devicesTable} from '../lib/airtable.mjs';
export function validSubscription(s){try{const u=new URL(s.endpoint);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&['fcm.googleapis.com','updates.push.services.mozilla.com','web.push.apple.com','wns2-par02p.notify.windows.com','notify.windows.com'].some(host=>u.hostname===host||u.hostname.endsWith('.'+host))&&typeof s.keys?.p256dh==='string'&&/^[\w-]{80,100}$/.test(s.keys.p256dh)&&typeof s.keys?.auth==='string'&&/^[\w-]{20,30}$/.test(s.keys.auth)&&s.endpoint.length<2048}catch{return false}}
export default wrap(async req=>{
 const device=authenticate(req);
 if(req.method==='GET')return json({publicKey:env('VAPID_PUBLIC_KEY')});
 method(req);const {subscription}=await body(req);
 if(subscription===null){const row=await find(devicesTable(),'{Device ID}='+quote(device));if(row)await airtable(devicesTable(),{method:'PATCH',id:row.id,data:{fields:{Subscription:''}}});return json({enabled:false});}
 if(!validSubscription(subscription))throw new HttpError(400,'Push subscription is not supported.');
 await upsert(devicesTable(),'Device ID',{'Device ID':device,Subscription:JSON.stringify(subscription)});return json({enabled:true});
});

export const config={path:["/api/push","/.netlify/functions/push"],rateLimit:{windowLimit:20,windowSize:60,aggregateBy:["ip","domain"]}};
