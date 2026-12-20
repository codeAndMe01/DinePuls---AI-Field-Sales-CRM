export class ApiError extends Error{constructor(public status:number,message:string,public data:Record<string,unknown>={}){super(message)}}
export async function api<T>(path:string,data?:unknown):Promise<T>{const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),path==='parse'?55000:20000);let r:Response;try{r=await fetch('/api/'+path,{method:data===undefined?'GET':'POST',headers:data===undefined?{}:{'Content-Type':'application/json'},body:data===undefined?undefined:JSON.stringify(data),credentials:'same-origin',cache:'no-store',signal:controller.signal});}catch(e){if(e instanceof Error&&(e.name==='TimeoutError'||e.name==='AbortError'))throw new ApiError(504,'Request timed out. Your draft is saved; retry.');throw new ApiError(0,'Connection interrupted. Check internet and retry.')}finally{clearTimeout(timer)}let b;try{b=await r.json()}catch{throw new ApiError(r.status,r.status===504?'Server timed out. Your draft is saved; retry.':r.status===404?'Backend API is missing from this deployment. Redeploy the latest GitHub commit.':r.status>=500?'Backend is unavailable. Check deployment and server environment variables.':'Server returned an unexpected response.')}if(!r.ok)throw new ApiError(r.status,b.error||'Unable to complete request.',b);return b}
export const toBase64=(blob:Blob)=>new Promise<string>((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result).split(',')[1]);r.onerror=()=>reject(r.error);r.readAsDataURL(blob)})
export function vapidBytes(s:string){const b=atob(s.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-s.length%4)%4));return Uint8Array.from(b,c=>c.charCodeAt(0))}
// Gemini supports WebM and OGG directly; avoid decoding and uploading a much larger WAV.
export async function prepareGeminiAudio(blob:Blob):Promise<{blob:Blob;mimeType:string}>{
 const mimeType=blob.type.split(';')[0].toLowerCase()
 if(['audio/webm','audio/ogg','audio/wav','audio/mpeg','audio/aac','audio/flac'].includes(mimeType))return {blob,mimeType}
 return {blob:await geminiAudio(blob),mimeType:'audio/wav'}
}
// Convert browser-dependent MediaRecorder containers (WebM/MP4) to PCM WAV,
// an audio format consistently accepted by Gemini. 16 kHz mono stays under payload limits.
export async function geminiAudio(blob:Blob):Promise<Blob>{
 const AudioCtor=window.AudioContext||(window as unknown as {webkitAudioContext:typeof AudioContext}).webkitAudioContext
 if(!AudioCtor)throw new Error('This browser cannot convert the audio. Try Chrome or Safari.')
 const ctx=new AudioCtor()
 try{
  const a=await ctx.decodeAudioData(await blob.arrayBuffer())
  const length=Math.ceil(a.duration*16000)
  if(length<=0||length>16000*46)throw new Error('Recording is too long or empty.')
  const offline=new OfflineAudioContext(1,length,16000),source=offline.createBufferSource()
  source.buffer=a;source.connect(offline.destination);source.start()
  const render=await offline.startRendering(),samples=render.getChannelData(0)
  const buf=new ArrayBuffer(44+samples.length*2),v=new DataView(buf)
  const ascii=(at:number,s:string)=>{for(let i=0;i<s.length;i++)v.setUint8(at+i,s.charCodeAt(i))}
  ascii(0,'RIFF');v.setUint32(4,buf.byteLength-8,true);ascii(8,'WAVE');ascii(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,16000,true);v.setUint32(28,32000,true);v.setUint16(32,2,true);v.setUint16(34,16,true);ascii(36,'data');v.setUint32(40,samples.length*2,true)
  for(let i=0;i<samples.length;i++){const x=Math.max(-1,Math.min(1,samples[i]));v.setInt16(44+i*2,x<0?x*32768:x*32767,true)}
  return new Blob([buf],{type:'audio/wav'})
 }finally{await ctx.close().catch(()=>{})}
}
