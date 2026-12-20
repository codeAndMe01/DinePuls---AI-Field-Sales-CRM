import {wrap,json,method,body,authenticate,uuid,validateLead,leadFields,normalizePhone,quote,HttpError} from '../lib/core.mjs';
import {airtable,find,upsert,leadsTable} from '../lib/airtable.mjs';
const legacy=()=>process.env.AIRTABLE_LEGACY_FIELDS==='true'||(process.env.AIRTABLE_LEGACY_FIELDS!=='false'&&(leadsTable()==='client_leads'||/^tbl[A-Za-z0-9]+$/.test(leadsTable())));
const key=s=>String(s||'').toLowerCase().trim().replace(/é/g,'e').replace(/[ .,_-]+/g,'');
const formulaKey=field=>"SUBSTITUTE(LOWER(REGEX_REPLACE(TRIM("+field+"&''),'[ .,_-]+','')),'é','e')";
const summary=r=>({id:r.id,business:r.fields?.['Business Name']||r.fields?.Company||r.fields?.Name||'',area:r.fields?.Area||'',owner:r.fields?.['Owner Name']||'',phone:r.fields?.Phone||r.fields?.['Phone Number']||'',interested:r.fields?.Interested||'Unknown',timeline:r.fields?.Timeline||'None',followUpAt:r.fields?.['Follow Up At']||'',notes:r.fields?.Notes||'',status:r.fields?.['Reminder Status']||''});
const visitStamp=v=>new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'medium'}).format(new Date(v));
function visitEntry(stamp,notes,changes=[]){return 'Visit · '+stamp+' IST\n'+[notes,...changes].filter(Boolean).join('\n')+(notes||changes.length?'':'No additional notes.')}
function legacyFields(fields,l,existing={}){if(!legacy())return fields;return {...fields,...(!existing.Name?{Name:l.business}:{}),...(!existing.Company?{Company:l.business}:{}),...(l.phone?{'Phone Number':l.phone}:{})}}
export default wrap(async req=>{
 const device=authenticate(req);
 if(req.method==='GET'){
  const result=await airtable(leadsTable(),{query:{filterByFormula:'{Device ID}='+quote(device),maxRecords:50,'sort[0][field]':'Created','sort[0][direction]':'desc'}});
  return json({leads:result.records.map(summary)});
 }
 method(req);const b=await body(req);if(!uuid(b.requestId))throw new HttpError(400,'Invalid request ID.');const lead=validateLead(b.lead);
 const visitAt=typeof b.visitAt==='string'&&Number.isFinite(Date.parse(b.visitAt))?b.visitAt:new Date().toISOString();
 const stamp=visitStamp(visitAt);
 const existing=await find(leadsTable(),'{Request ID}='+quote(b.requestId));
 if(existing)return json({id:existing.id,replayed:true});
 const phone=normalizePhone(lead.phone);
 const businessField=legacy()?'IF({Business Name},{Business Name},IF({Company},{Company},{Name}))':'{Business Name}';
 const clauses=[];if(lead.business&&lead.area)clauses.push('AND('+formulaKey(businessField)+'='+quote(key(lead.business))+','+formulaKey('{Area}')+'='+quote(key(lead.area))+')');
 if(phone){
  clauses.push('{Normalized Phone}='+quote(phone));
  if(legacy()&&/^\d{10}$/.test(phone)){
   const digits="REGEX_REPLACE({Phone Number}&'','[^0-9]','')";
   clauses.push('AND(OR(LEN('+digits+')=10,AND(LEN('+digits+')=12,LEFT('+digits+',2)="91"),AND(LEN('+digits+')=11,LEFT('+digits+',1)="0")),RIGHT('+digits+',10)='+quote(phone)+')');
  }
 }
 const matches=(await airtable(leadsTable(),{query:{filterByFormula:'OR('+clauses.join(',')+')',maxRecords:10}})).records;
 if(matches.length>1)return json({duplicate:true,conflict:true,error:'Multiple existing leads match this café or phone. Correct the details or ask your CRM administrator to resolve the duplicates.'},409);
 const match=matches[0];
 if(match){
  const old=summary(match);
  if(old.notes.includes('Visit · '+stamp+' IST\n')&&b.visitAt)return json({id:match.id,replayed:true,updated:true});
  if(b.confirmExistingId!==match.id)return json({duplicate:true,existing:{id:old.id,business:old.business,area:old.area,owner:old.owner,phone:old.phone},error:'Lead already exists. Confirm that this is the same café to add the new visit.'},409);
  const fields={'Request ID':b.requestId},changes=[];
  for(const [k,col,label] of [['owner','Owner Name','Contact'],['phone','Phone','Phone'],['interested','Interested','Interest']]){
   const value=lead[k];if(value&&value!=='Unknown'&&value!==old[k]){fields[col]=value;changes.push(label+': '+value);}
  }
  if(phone){fields['Normalized Phone']=phone;if(!match.fields.Phone)fields.Phone=lead.phone;}
  if(!match.fields['Business Name']&&(old.business||lead.business))fields['Business Name']=old.business||lead.business;
  if(!old.area)fields.Area=lead.area;
  if(lead.followUpAt&&lead.followUpAt!==old.followUpAt){Object.assign(fields,{'Device ID':device,Timeline:lead.timeline,'Follow Up At':lead.followUpAt,'Reminder Status':'Pending','Reminder Sent At':null});changes.push('Follow-up: '+visitStamp(lead.followUpAt)+' IST');}
  fields.Notes=[old.notes,visitEntry(stamp,lead.notes,changes)].filter(Boolean).join('\n\n');
  const row=await airtable(leadsTable(),{method:'PATCH',id:match.id,data:{fields:legacyFields(fields,{business:old.business||lead.business,phone:fields.Phone||old.phone},match.fields)}});
  return json({id:row.id,updated:true});
 }
 if(b.confirmExistingId)throw new HttpError(409,'The matching lead changed. Review and save again.');
 if(!lead.business||!lead.area)throw new HttpError(400,'New café: enter business name and area before saving.');
 const fields=leadFields({...lead,notes:visitEntry(stamp,lead.notes)},b.requestId,device);
 const row=await upsert(leadsTable(),'Request ID',legacyFields(fields,lead));return json({id:row.id},201);
});
export const config={path:["/api/leads","/.netlify/functions/leads"],rateLimit:{windowLimit:45,windowSize:60,aggregateBy:["ip","domain"]}};
