import {env,HttpError} from './core.mjs';
export const leadsTable=()=>process.env.AIRTABLE_LEADS_TABLE||'Leads';
export const devicesTable=()=>process.env.AIRTABLE_DEVICES_TABLE||'Devices';
export async function airtable(table,{method='GET',query={},data,id}={}){
 if(!process.env.AIRTABLE_TOKEN||!process.env.AIRTABLE_BASE_ID)throw new HttpError(503,'CRM storage is not configured. Ask your team owner to set AIRTABLE_TOKEN and AIRTABLE_BASE_ID in the server environment and redeploy.');
 const url=new URL('https://api.airtable.com/v0/'+encodeURIComponent(env('AIRTABLE_BASE_ID'))+'/'+encodeURIComponent(table)+(id?'/'+encodeURIComponent(id):''));
 for(const [k,v] of Object.entries(query))url.searchParams.set(k,String(v));
 const res=await fetch(url,{method,headers:{Authorization:'Bearer '+env('AIRTABLE_TOKEN'),'Content-Type':'application/json'},body:data?JSON.stringify(data):undefined,signal:AbortSignal.timeout(8500)});
 if(!res.ok){console.error('Airtable HTTP',res.status);throw new HttpError(res.status===429?429:502,'CRM is temporarily unavailable. Check Airtable configuration or retry.')}
 return res.json();
}
export const find=async(table,formula)=> (await airtable(table,{query:{filterByFormula:formula,maxRecords:1}})).records[0];
export const upsert=async(table,key,fields)=> (await airtable(table,{method:'PATCH',data:{performUpsert:{fieldsToMergeOn:[key]},records:[{fields}]}})).records[0];
