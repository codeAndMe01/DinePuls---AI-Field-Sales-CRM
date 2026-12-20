import React,{useEffect,useRef,useState} from 'react'
import {createRoot} from 'react-dom/client'
import {Mic,Settings,ArrowUpRight,Check,ChevronLeft,WifiOff,Radio,History,Plus,Square,LoaderCircle, Bell, X, Lock, CircleHelp, ArrowRight, AudioLines, CloudOff} from 'lucide-react'
import {api,ApiError,toBase64,vapidBytes,geminiAudio} from './api'
import {blank,followDate,extractedFollowDate,localDateTime,type Draft,type Lead,type SavedLead,type Timeline} from './types'
import {readDraft,writeDraft,clearDraft,listQueued,queueDraft,removeQueued} from './storage'
import './style.css'

type Phase='idle'|'recording'|'processing'|'review'|'saved'
type Panel='settings'|'history'|null
type Match={id:string;business:string;area:string;owner:string;phone:string}
const timeLabel=(s:string)=>s?new Date(s).toLocaleString([],{dateStyle:'medium',timeStyle:'short'}):'No follow-up'
function App(){
 const [phase,setPhase]=useState<Phase>('idle'),[draft,setDraft]=useState<Draft|null>(null),[online,setOnline]=useState(navigator.onLine),[auth,setAuth]=useState(false),[authChecked,setAuthChecked]=useState(false),[code,setCode]=useState(''),[error,setError]=useState(''),[panel,setPanel]=useState<Panel>(null),[busy,setBusy]=useState(false),[seconds,setSeconds]=useState(0),[duplicate,setDuplicate]=useState<Match|null>(null),[conflict,setConflict]=useState(false),[updated,setUpdated]=useState(false),[extraRecording,setExtraRecording]=useState(false),[history,setHistory]=useState<SavedLead[]>([]),[push,setPush]=useState(false),[savedName,setSavedName]=useState(''),[queued,setQueued]=useState<Draft[]>([])
 const recorder=useRef<MediaRecorder|null>(null), stream=useRef<MediaStream|null>(null), timer=useRef<ReturnType<typeof setInterval>|null>(null), holding=useRef(false), starting=useRef(false), mounted=useRef(true), currentDraft=useRef<Draft|null>(null), activeId=useRef('')
 const errorText=(e:unknown)=>e instanceof Error?e.message:'Something went wrong. Please retry.'
 function fail(e:unknown){if(e instanceof ApiError&&e.status===401)setAuth(false);setError(errorText(e))}
 async function persist(d:Draft){currentDraft.current=d;setDraft(d);try{await writeDraft(d)}catch{setError('Local draft could not be stored. Keep this screen open until it is saved.')}}
 async function refreshAuth(){try{await api('session');setAuth(true)}catch{setAuth(false)}finally{setAuthChecked(true)}}
 useEffect(()=>{
  mounted.current=true
  readDraft().then(d=>{if(d&&mounted.current){currentDraft.current=d;setDraft(d);setPhase('review')}}).catch(()=>setError('Offline storage is unavailable.'))
  refreshAuth()
  listQueued().then(setQueued).catch(()=>{})
  const update=()=>{setOnline(navigator.onLine);if(navigator.onLine)refreshAuth()}
  window.addEventListener('online',update);window.addEventListener('offline',update)
  if('serviceWorker' in navigator&&import.meta.env.PROD)navigator.serviceWorker.register('/sw.js').then(async r=>{const s=await r.pushManager?.getSubscription();setPush(!!s)}).catch(()=>{})
  return()=>{mounted.current=false;window.removeEventListener('online',update);window.removeEventListener('offline',update);stream.current?.getTracks().forEach(t=>t.stop());if(timer.current)clearInterval(timer.current)}
 },[])
 async function unlock(e:React.FormEvent){e.preventDefault();setBusy(true);setError('');try{await api('session',{code});setAuth(true);setCode('')}catch(e){fail(e)}finally{setBusy(false)}}
 function stop(){holding.current=false;if(recorder.current?.state==='recording')recorder.current.stop();if(timer.current){clearInterval(timer.current);timer.current=null}}
 async function parseAudio(d:Draft){
  if(!d.audio)return
  if(!navigator.onLine||!auth){setPhase('review');setError(!navigator.onLine?'Recording saved on this device. Reconnect to extract details.':'Recording saved. Unlock to extract details.');return}
  setPhase('processing');setError('')
  try{const wav=await geminiAudio(d.audio);const {lead,followUpLocal}=await api<{lead:Lead;followUpLocal?:string}>('parse',{audio:await toBase64(wav),mimeType:'audio/wav',localNow:localDateTime(new Date().toISOString())});const merged={...d.lead};for(const k of ['business','area','owner','phone'] as const)if(lead[k])merged[k]=lead[k];if(lead.interested!=='Unknown')merged.interested=lead.interested;if(lead.timeline!=='None'){merged.timeline=lead.timeline;merged.followUpAt=extractedFollowDate(lead.timeline,followUpLocal)}if(lead.notes&&lead.notes!==merged.notes)merged.notes=[merged.notes,lead.notes].filter(Boolean).join('\n').slice(0,1500);const out={...d,lead:merged,audio:undefined};await persist(out);setDuplicate(null);setConflict(false);setPhase('review')}catch(e){fail(e);setPhase('review')}
 }
 async function begin(extra=false){
  if(starting.current||recorder.current?.state==='recording'||busy||(!extra&&phase!=='idle')||(extra&&phase!=='review'))return
  if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder){setError('Microphone recording requires HTTPS and a supported browser. You can enter a lead manually.');return}
  holding.current=true;starting.current=true;setError('');setSeconds(0)
  try{
   const s=await navigator.mediaDevices.getUserMedia({audio:true});stream.current=s
   if(!holding.current){s.getTracks().forEach(t=>t.stop());setError('Microphone ready. Press and hold again to record.');return}
   const mimes=['audio/webm;codecs=opus','audio/mp4','audio/ogg;codecs=opus','audio/webm']
   const mime=mimes.find(m=>MediaRecorder.isTypeSupported(m));const r=new MediaRecorder(s,mime?{mimeType:mime,audioBitsPerSecond:64000}:undefined);recorder.current=r
   const chunks:Blob[]=[];let failed=false;const previous=extra?currentDraft.current:null;activeId.current=previous?.id||crypto.randomUUID()
   r.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)}
   r.onerror=()=>{failed=true;setError('Recording failed. Please try again.');stop();setExtraRecording(false);setPhase(extra?'review':'idle')}
   r.onstop=async()=>{
    s.getTracks().forEach(t=>t.stop());recorder.current=null;setExtraRecording(false)
    if(failed)return
    const blob=new Blob(chunks,{type:r.mimeType||chunks[0]?.type||'audio/webm'})
    if(blob.size<100){setPhase(extra?'review':'idle');setError('Hold the microphone while speaking, then release.');return}
    if(blob.size>3000000){setPhase(extra?'review':'idle');setError('Recording too large. Please record a shorter note.');return}
    const d={...previous,id:activeId.current,lead:previous?.lead||blank(),visitAt:previous?.visitAt||new Date().toISOString(),audio:blob};await persist(d);await parseAudio(d)
   }
   r.start(250);if(extra)setExtraRecording(true);else setPhase('recording');let n=0;timer.current=setInterval(()=>{n++;setSeconds(n);if(n>=45)stop()},1000)
  }catch(e){stream.current?.getTracks().forEach(t=>t.stop());setError('Microphone access was denied or unavailable. Use manual entry or enable permission.');setExtraRecording(false);setPhase(extra?'review':'idle')}finally{starting.current=false}
 }
 function pointerDown(e:React.PointerEvent<HTMLButtonElement>){if(e.button!==0)return;e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId);void begin()}
 function updateLead<K extends keyof Lead>(key:K,value:Lead[K]){const d=currentDraft.current;if(!d)return;setDuplicate(null);setConflict(false);const lead={...d.lead,[key]:value};if(key==='timeline')lead.followUpAt=followDate(value as Timeline);void persist({...d,lead,pending:false})}
 async function newManual(){const d={id:crypto.randomUUID(),lead:blank(),visitAt:new Date().toISOString()};setError('');await persist(d);setPhase('review')}
 async function keepDraftAndCapture(){
  const d=currentDraft.current;if(!d)return;setBusy(true);try{await queueDraft(d);await clearDraft();currentDraft.current=null;setDraft(null);setQueued(await listQueued());setPhase('idle');setError('');setDuplicate(null);setConflict(false)}catch(e){fail(e)}finally{setBusy(false)}
 }
 async function discard(){if(!confirm('Discard this draft?'))return;try{if(currentDraft.current)await removeQueued(currentDraft.current.id);await clearDraft();listQueued().then(setQueued);currentDraft.current=null;setDraft(null);setPhase('idle');setError('');setDuplicate(null);setConflict(false)}catch(e){fail(e)}}
 async function save(confirmExistingId?:string){
  let d=currentDraft.current;if(!d)return
  if(!d.visitAt){d={...d,visitAt:new Date().toISOString()};await persist(d)}
  setError('');setBusy(true)
  const l=d.lead;
  try{
   if((!l.business.trim()||!l.area.trim())&&!l.phone.trim())throw new Error('Enter café name and area, or an existing phone number.')
   if(l.timeline!=='None'&&!l.followUpAt)throw new Error('Choose a follow-up date and time.')
   if(!navigator.onLine){await queueDraft(d);await clearDraft();currentDraft.current=null;setDraft(null);setPhase('idle');setQueued(await listQueued());setError('Saved offline. Open queued drafts to sync when connected.');return}
   if(!auth){setError('Unlock the app before syncing.');return}
   const result=await api<{id:string;updated?:boolean}>('leads',{requestId:d.id,lead:l,visitAt:d.visitAt,confirmExistingId});setUpdated(!!result.updated)
   setSavedName(duplicate?.business||l.business||l.phone);await removeQueued(d.id);await clearDraft();setQueued(await listQueued());currentDraft.current=null;setDraft(null);setDuplicate(null);setConflict(false);setPhase('saved')
  }catch(e){if(e instanceof ApiError&&e.status===409&&e.data.duplicate){setDuplicate((e.data.existing as Match)||null);setConflict(!!e.data.conflict);setError(e.message)}else{fail(e);await persist({...d,pending:true})}}finally{setBusy(false)}
 }
 async function openHistory(){setPanel('history');setHistory([]);setError('');setBusy(true);try{setQueued(await listQueued());if(!navigator.onLine)return;const r=await api<{leads:SavedLead[]}>('leads');setHistory(r.leads)}catch(e){fail(e)}finally{setBusy(false)}}
 async function openQueued(d:Draft){if(currentDraft.current){setError('Finish or discard the active draft before opening another.');return}await persist(d);setPanel(null);setPhase('review');setError('');setDuplicate(null);setConflict(false)}
 async function notification(enable:boolean){setBusy(true);setError('');try{
  if(!('serviceWorker'in navigator)||!('PushManager'in window)||!('Notification'in window))throw new Error('Push is not supported here. On iPhone, install Fieldvoice on your Home Screen first.')
  if(!auth)throw new Error('Unlock Fieldvoice first.')
  if(!import.meta.env.PROD)throw new Error('Enable push in the production build on HTTPS.')
  if(enable){const permission=await Notification.requestPermission();if(permission!=='granted')throw new Error('Notification permission was not granted.')}
  const registration=await Promise.race([navigator.serviceWorker.ready,new Promise<never>((_,reject)=>setTimeout(()=>reject(new Error('Service worker not ready. Reload and retry.')),8000))]);let sub=await registration.pushManager.getSubscription()
  if(enable){const {publicKey}=await api<{publicKey:string}>('push');sub=sub||await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:vapidBytes(publicKey)});await api('push',{subscription:sub.toJSON()});setPush(true)}
  else{await api('push',{subscription:null});await sub?.unsubscribe();setPush(false)}
 }catch(e){fail(e)}finally{setBusy(false)}}
 const micActive=phase==='recording'
 return <div className="app">
  <header className="top"><div className="brand select-none"><div className="brandmark"><AudioLines size={21}/></div><span>fieldvoice<span className="branddot">.</span></span></div><div className="top-actions"><button className="icon-btn" aria-label="Lead history" onClick={openHistory}><History size={21}/></button><button className="icon-btn" aria-label="Settings" onClick={()=>{setPanel('settings');setError('')}}><Settings size={20}/></button></div></header>
  <main>
   <div className="connection"><span className={'status-dot '+(!online?'offline':'')}/>{online?(auth?'Ready to capture':authChecked?'Not unlocked':'Connecting…'):'Offline · drafts stay on device'}{!auth&&online&&authChecked&&<button className="text-link" onClick={()=>setPanel('settings')}>Unlock <ArrowUpRight size={13}/></button>}</div>
   {phase==='idle'||phase==='recording'?<section className="capture">
    <div className="hero-copy w-full"><h1>{micActive?'Listening…':<>Capture a lead.</>}</h1><p>{micActive?'Release when you have finished speaking.':'Speak naturally. We’ll extract the details.'}</p></div>
    <div className="record-guide"><b>Bolne ka pattern</b><p>Café name → Area → Contact &amp; role → Phone → Interest → Follow-up → Notes</p><small>Repeat visit: café + area or existing phone, then new notes.</small><small>“Sample Café, Vikas Nagar. Asha manager hain. Interested hain, kal 4 baje call karna hai. Demo chahiye.”</small></div>
    <div className={'mic-area '+(micActive?'is-recording':'')}><div className="orbit orbit-outer"/><div className="orbit orbit-inner"/><div className="mic-shadow"/><button className="mic-button" aria-label={micActive?'Stop recording':'Hold to speak'} onPointerDown={pointerDown} onPointerUp={stop} onPointerCancel={stop} onLostPointerCapture={stop} onKeyDown={e=>{if((e.key===' '||e.key==='Enter')&&!e.repeat){e.preventDefault();void begin()}}} onKeyUp={e=>{if(e.key===' '||e.key==='Enter'){e.preventDefault();stop()}}} onBlur={stop} onContextMenu={e=>e.preventDefault()}>{micActive?<Square size={42} fill="currentColor"/>:<Mic size={55} strokeWidth={1.7}/>}</button></div>
    <div className="mic-caption"><strong>{micActive?'Recording · 0:'+String(seconds).padStart(2,'0'):'Hold to speak'}</strong><span>{micActive?'45 seconds maximum':'Hindi · Hinglish · English'}</span></div>
    <button className="manual" onClick={()=>{void newManual()}} disabled={micActive}><Plus size={18}/> Enter details manually</button>
    {queued.length>0&&<button className="manual" onClick={openHistory}><CloudOff size={17}/> {queued.length} queued {queued.length===1?'draft':'drafts'}</button>}

   </section>:phase==='processing'?<section className="center-state"><div className="state-icon"><LoaderCircle size={40} className="spin"/></div><h1>Making sense<br/>of your visit.</h1><p>Gemini is extracting your lead. This may take up to 50 seconds. Your original recording is saved on this device.</p></section>:phase==='review'&&draft?<section className="review">
    <div className="section-top"><button className="back" onClick={discard} disabled={busy||extraRecording}><ChevronLeft size={18}/> Discard draft</button><span className="small-tag"><Check size={13}/> Local draft</span></div>
    {draft.audio&&<button className="manual" disabled={busy} onClick={()=>void keepDraftAndCapture()}><Plus size={17}/> Keep draft &amp; start a new recording</button>}
    <h1>Review your lead.</h1><p>Check the details. Missing information stays unknown; repeat visits update the existing lead.</p>
    {draft.audio&&<div className="audio-box"><AudioLines size={22}/><div><b>Voice note stored</b><small>Your recording is safe. Retry extraction or enter the details manually.</small></div><button disabled={busy||!online||!auth} onClick={()=>void parseAudio(draft)}>Extract <ArrowRight size={15}/></button></div>}
    {!draft.audio&&<button className="secondary" disabled={busy} onClick={()=>extraRecording?stop():void begin(true)}>{extraRecording?<Square size={17}/>:<Mic size={17}/>} {extraRecording?'Stop recording · '+seconds+'s':'Add missing details by voice'}</button>}
    <fieldset className="form-card" disabled={busy||extraRecording}>
    <label>Business name<input value={draft.lead.business} maxLength={200} placeholder="e.g. Gatherings Café" onChange={e=>updateLead('business',e.target.value)}/></label>
    <label>Area<input value={draft.lead.area} maxLength={200} placeholder="e.g. Vikas Nagar, Sector 8" onChange={e=>updateLead('area',e.target.value)}/></label>
    <div className="two"><label>Contact / role<input value={draft.lead.owner} maxLength={200} placeholder="Not mentioned" onChange={e=>updateLead('owner',e.target.value)}/></label><label>Phone number<input type="tel" value={draft.lead.phone} maxLength={40} placeholder="Not mentioned" onChange={e=>updateLead('phone',e.target.value)}/></label></div>
    <label>Interested?</label><div className="segments">{(['Yes','No','Unknown'] as const).map(x=><button key={x} className={draft.lead.interested===x?'selected':''} onClick={()=>updateLead('interested',x)}>{x}</button>)}</div>
    <label>Follow-up timeline <small>(None = no new follow-up)</small></label><div className="segments">{(['Today','Tomorrow','Custom','None'] as const).map(x=><button key={x} className={draft.lead.timeline===x?'selected':''} onClick={()=>updateLead('timeline',x)}>{x}</button>)}</div>
    {draft.lead.timeline!=='None'&&<><label>Follow-up date & time<input type="datetime-local" value={localDateTime(draft.lead.followUpAt)} onChange={e=>updateLead('followUpAt',e.target.value?new Date(e.target.value).toISOString():'')}/></label><small className="hint">{push?'Reminder will be scheduled for this device.':'Enable notifications in Settings for browser reminders.'}</small></>}
    <label>Visit notes<textarea rows={3} maxLength={1500} value={draft.lead.notes} placeholder="New discussion, requirement or next step" onChange={e=>updateLead('notes',e.target.value)}/></label>
    </fieldset>
    {duplicate&&<div className="duplicate-card"><b>Lead already exists</b><p>{duplicate.business} · {duplicate.area}</p><small>{[duplicate.owner,duplicate.phone].filter(Boolean).join(' · ')}</small><p>Confirm only if this is the same café. Existing details stay intact where no new information was given. New notes are appended to its visit history.</p><button className="primary" disabled={busy||extraRecording} onClick={()=>void save(duplicate.id)}>Update existing lead <ArrowRight size={18}/></button></div>}
    {!duplicate&&<button className="primary" disabled={busy||extraRecording||conflict} onClick={()=>void save()}>{busy?<LoaderCircle className="spin" size={20}/>:draft.pending?<CloudOff size={20}/>:<Check size={20}/>} {online?'Save lead':'Keep offline draft'} <ArrowRight size={19}/></button>}
   </section>:phase==='saved'?<section className="center-state"><div className="state-icon"><Check size={46}/></div><h1>{updated?'Visit updated.':'Lead captured.'}</h1><p><b>{savedName}</b> {updated?'has a new visit in the same CRM record.':'is now in your Airtable CRM.'}</p><button className="primary" onClick={()=>{setPhase('idle');setError('')}}><Plus size={20}/> Capture another lead <ArrowRight size={18}/></button><button className="manual" onClick={openHistory}>View recent leads</button></section>:null}
   {error&&!panel&&<div role="alert" className="alert"><span>{error}</span><button aria-label="Dismiss message" onClick={()=>setError('')}><X size={17}/></button></div>}
  </main>
  <footer><span><Lock size={13}/> Server-side keys · v2.2</span></footer>
  {panel&&<div className="overlay" onClick={()=>setPanel(null)}><aside className="drawer" role="dialog" aria-modal="true" aria-label={panel==='settings'?'Settings':'Recent leads'} onClick={e=>e.stopPropagation()}><div className="drawer-handle"/><div className="drawer-title"><h2>{panel==='settings'?'Settings':'Recent leads'}</h2><button className="icon-btn" aria-label="Close" onClick={()=>setPanel(null)}><X size={22}/></button></div>
  {panel==='settings'?<><div className="settings-card"><Lock size={21}/><div><b>{auth?'Workspace unlocked':'Unlock workspace'}</b><p>{auth?'Connected to the secured server.':'Enter the workspace access code set in the hosting environment.'}</p></div></div>
  {!auth&&<form onSubmit={unlock}><label>Access code<input type="password" autoComplete="current-password" value={code} onChange={e=>setCode(e.target.value)} required/></label><button className="primary" disabled={busy}>Unlock workspace <ArrowRight size={18}/></button></form>}
  <div className="settings-card"><Bell size={22}/><div><b>Follow-up reminders</b><p>{push?'Browser subscription enabled.':'Receive a push when a follow-up is due.'}</p></div><button className={'switch '+(push?'on':'')} role="switch" aria-checked={push} aria-label="Follow-up notifications" disabled={busy} onClick={()=>void notification(!push)}><span/></button></div>
  <div className="settings-card"><Radio size={22}/><div><b>Gemini + Airtable</b><p>Credentials are configured securely on the hosting platform, never stored in your browser.</p></div></div>
  <div className="settings-card"><Plus size={22}/><div><b>Install on your phone</b><p>Android: browser menu → Install app. iPhone: Safari Share → Add to Home Screen.</p></div></div>
  </>:<>{queued.length>0&&<><div className="queue-heading">Offline queue · {queued.length}</div>{queued.map(d=><button className="lead-row queue-row" key={d.id} onClick={()=>void openQueued(d)}><div><h3>{d.lead.business||'Untitled draft'}</h3><p>{d.lead.area||'Voice note'} · Awaiting sync</p></div><ArrowRight size={18}/></button>)}</>}{busy?<div className="loading"><LoaderCircle className="spin"/> Loading leads…</div>:history.length?history.map(l=><article className="lead-row" key={l.id}><div><h3>{l.business}</h3><p>{l.area}{l.owner?' · '+l.owner:''}</p><small>{timeLabel(l.followUpAt)}{l.status?' · '+l.status:''}</small></div><span className="small-tag">{l.interested||'Unknown'}</span></article>):<p className="empty">No recent leads to show on this device.</p>}</>}
  {error&&<div className="alert" role="alert">{error}</div>}</aside></div>}
 </div>
}
createRoot(document.getElementById('root')!).render(<App/>)
