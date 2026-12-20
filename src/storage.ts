import type {Draft} from './types'
function db():Promise<IDBDatabase>{return new Promise((resolve,reject)=>{const r=indexedDB.open('fieldvoice',1);r.onupgradeneeded=()=>r.result.createObjectStore('drafts');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})}
async function transaction<T>(mode:IDBTransactionMode,action:(s:IDBObjectStore)=>IDBRequest<T>):Promise<T>{const d=await db();return new Promise((resolve,reject)=>{const tx=d.transaction('drafts',mode);const req=action(tx.objectStore('drafts'));tx.oncomplete=()=>{d.close();resolve(req.result)};tx.onerror=tx.onabort=()=>{d.close();reject(tx.error)}})}
export const readDraft=()=>transaction<Draft|undefined>('readonly',s=>s.get('active'))
let queue:Promise<unknown>=Promise.resolve()
function enqueue<T>(fn:()=>Promise<T>):Promise<T>{const p=queue.catch(()=>{}).then(fn);queue=p;return p}
export const writeDraft=(d:Draft)=>enqueue(()=>transaction('readwrite',s=>s.put(d,'active')))
export const clearDraft=()=>enqueue(()=>transaction('readwrite',s=>s.delete('active')))
export const listQueued=async():Promise<Draft[]>=>{await queue.catch(()=>{});const all=await transaction<Draft[]>('readonly',s=>s.getAll());const active=await readDraft();return all.filter(d=>d.pending&&d.id!==active?.id)}
export const queueDraft=(d:Draft)=>enqueue(()=>transaction('readwrite',s=>s.put({...d,pending:true},'queued:'+d.id)))
export const removeQueued=(id:string)=>enqueue(()=>transaction('readwrite',s=>s.delete('queued:'+id)))
