export type Timeline='None'|'Today'|'Tomorrow'|'Custom'
export type Lead={business:string;area:string;owner:string;phone:string;interested:'Unknown'|'Yes'|'No';timeline:Timeline;notes:string;followUpAt:string}
export type Draft={id:string;lead:Lead;visitAt?:string;audio?:Blob;pending?:boolean}
export type SavedLead=Lead&{id:string;status:string}
export const blank=():Lead=>({business:'',area:'',owner:'',phone:'',interested:'Unknown',timeline:'None',notes:'',followUpAt:''})
export function localDateTime(iso:string){if(!iso)return '';const d=new Date(iso);return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16)}
export function followDate(t:Timeline){if(t==='None')return '';const d=new Date();if(t==='Tomorrow')d.setDate(d.getDate()+1);d.setHours(9,0,0,0);if(d.getTime()<Date.now())d.setTime(Date.now()+15*60000);return d.toISOString()}

export function extractedFollowDate(t:Timeline,local?:string){
 if(t==='None')return ''
 if(local&&/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(local)){const d=new Date(local.length===10?local+'T09:00':local);if(Number.isFinite(d.getTime()))return d.toISOString()}
 return t==='Custom'?'':followDate(t)
}
