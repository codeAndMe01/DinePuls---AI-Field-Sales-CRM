import React,{useEffect,useRef,useState} from 'react'
import {createRoot} from 'react-dom/client'
import {Mic,Settings,ArrowUpRight,Check,ChevronLeft,WifiOff,Radio,History,Plus,Square,LoaderCircle, Bell, X, Lock, CircleHelp, ArrowRight, AudioLines, CloudOff} from 'lucide-react'
import {api,ApiError,toBase64,vapidBytes,prepareGeminiAudio} from './api'
import {blank,followDate,extractedFollowDate,localDateTime,type Draft,type Lead,type SavedLead,type Timeline} from './types'
import {readDraft,writeDraft,clearDraft,listQueued,queueDraft,removeQueued} from './storage'
import './style.css'

type Phase='idle'|'recording'|'processing'|'recover'|'review'|'saved'
type Panel='settings'|'history'|'signin'|null
type Match={id:string;business:string;area:string;owner:string;phone:string}
const timeLabel=(s:string)=>s?new Date(s).toLocaleString([],{dateStyle:'medium',timeStyle:'short'}):'No follow-up'
function App(){
 const [phase,setPhase]=useState<Phase>('idle'),[draft,setDraft]=useState<Draft|null>(null),[online,setOnline]=useState(navigator.onLine),[auth,setAuth]=useState(false),[authChecked,setAuthChecked]=useState(false),[code,setCode]=useState(''),[error,setError]=useState(''),[panel,setPanel]=useState<Panel>(null),[busy,setBusy]=useState(false),[seconds,setSeconds]=useState(0),[duplicate,setDuplicate]=useState<Match|null>(null),[conflict,setConflict]=useState(false),[updated,setUpdated]=useState(false),[extraRecording,setExtraRecording]=useState(false),[history,setHistory]=useState<SavedLead[]>([]),[push,setPush]=useState(false),[savedName,setSavedName]=useState(''),[queued,setQueued]=useState<Draft[]>([])
 const [showCode,setShowCode]=useState(false),[codeHelp,setCodeHelp]=useState(false),[deleteConfirm,setDeleteConfirm]=useState(false),[notice,setNotice]=useState(''),[authProblem,setAuthProblem]=useState(false)
 const recorder=useRef<MediaRecorder|null>(null), stream=useRef<MediaStream|null>(null), timer=useRef<ReturnType<typeof setInterval>|null>(null), holding=useRef(false), starting=useRef(false), mounted=useRef(true), currentDraft=useRef<Draft|null>(null), activeId=useRef(''),parsing=useRef(false)
 const errorText=(e:unknown)=>e instanceof Error?e.message:'Something went wrong. Please retry.'
 function fail(e:unknown){if(e instanceof ApiError&&e.status===401)setAuth(false);setError(errorText(e))}
 async function persist(d:Draft){currentDraft.current=d;setDraft(d);try{await writeDraft(d)}catch{setError('Local draft could not be stored. Keep this screen open until it is saved.')}}
 async function refreshAuth(){try{await api('session');setAuth(true);setAuthProblem(false)}catch(e){setAuth(false);setAuthProblem(!(e instanceof ApiError&&e.status===401))}finally{setAuthChecked(true)}}
 useEffect(()=>{
  mounted.current=true
  readDraft().then(d=>{if(d&&mounted.current){currentDraft.current=d;setDraft(d);setPhase(d.audio?'recover':'review')}}).catch(()=>setError('Offline storage is unavailable.'))
  refreshAuth()
  listQueued().then(setQueued).catch(()=>{})
  const update=()=>{setOnline(navigator.onLine);if(navigator.onLine)refreshAuth()}
  window.addEventListener('online',update);window.addEventListener('offline',update)
  if('serviceWorker' in navigator&&import.meta.env.PROD)navigator.serviceWorker.register('/sw.js').then(async r=>{const s=await r.pushManager?.getSubscription();setPush(!!s)}).catch(()=>{})
  return()=>{mounted.current=false;window.removeEventListener('online',update);window.removeEventListener('offline',update);stream.current?.getTracks().forEach(t=>t.stop());if(timer.current)clearInterval(timer.current)}
 },[])
 async function unlock(e:React.FormEvent){e.preventDefault();setBusy(true);setError('');try{await api('session',{code});setAuth(true);setAuthProblem(false);setCode('');setShowCode(false);setCodeHelp(false);setPanel(null);if(currentDraft.current?.audio){void parseAudio(currentDraft.current,true)}else setNotice('Signed in. You can start recording.')}catch(e){fail(e)}finally{setBusy(false)}}
 function stop(){holding.current=false;if(recorder.current?.state==='recording')recorder.current.stop();if(timer.current){clearInterval(timer.current);timer.current=null}}
 async function parseAudio(d:Draft,signedIn=auth){
  if(!d.audio||parsing.current)return
  if(!navigator.onLine||!signedIn){setPhase('recover');setError(!navigator.onLine?'You’re offline. Your recording is safe.':'Sign in to continue with your saved recording.');return}
  parsing.current=true;setPhase('processing');setError('')
  try{
   const {blob,mimeType}=await prepareGeminiAudio(d.audio)
   const {lead,followUpLocal}=await api<{lead:Lead;followUpLocal?:string}>('parse',{audio:await toBase64(blob),mimeType,localNow:localDateTime(d.visitAt||new Date().toISOString())})
   const merged={...d.lead}
   for(const k of ['business','area','owner','phone'] as const)if(lead[k])merged[k]=lead[k]
   if(lead.interested!=='Unknown')merged.interested=lead.interested
   if(lead.timeline!=='None'){merged.timeline=lead.timeline;merged.followUpAt=extractedFollowDate(lead.timeline,followUpLocal)}
   if(lead.notes&&lead.notes!==merged.notes)merged.notes=[merged.notes,lead.notes].filter(Boolean).join('\n').slice(0,1500)
   const out={...d,lead:merged,audio:undefined}
   await persist(out)
   if(['business','area','phone'].some(k=>merged[k as keyof Lead]!==d.lead[k as keyof Lead])){setDuplicate(null);setConflict(false)}
   setPhase('review')
  }catch(e){fail(e);setPhase('recover')}finally{parsing.current=false}
 }
 async function begin(extra=false){
  if(!auth&&navigator.onLine){setPanel('signin');setError('');return}
  setNotice('');
  if(starting.current||recorder.current?.state==='recording'||busy||(!extra&&phase!=='idle')||(extra&&phase!=='review'))return
  if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder){setError('Microphone recording requires HTTPS and a supported browser. You can enter a lead manually.');return}
  holding.current=true;starting.current=true;setError('');setSeconds(0)
  try{
   const s=await navigator.mediaDevices.getUserMedia({audio:true});stream.current=s
   if(!holding.current){s.getTracks().forEach(t=>t.stop());setError('Microphone ready. Press and hold again to record.');return}
   const mimes=['audio/webm;codecs=opus','audio/ogg;codecs=opus','audio/mp4','audio/webm']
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
    const d={...previous,id:activeId.current,lead:previous?.lead||blank(),visitAt:previous?.visitAt||new Date().toISOString(),audio:blob};setPhase('processing');await persist(d);await parseAudio(d)
   }
   r.start(250);if(extra)setExtraRecording(true);else setPhase('recording');let n=0;timer.current=setInterval(()=>{n++;setSeconds(n);if(n>=45)stop()},1000)
  }catch(e){stream.current?.getTracks().forEach(t=>t.stop());setError('Microphone access was denied or unavailable. Use manual entry or enable permission.');setExtraRecording(false);setPhase(extra?'review':'idle')}finally{starting.current=false}
 }
 function pointerDown(e:React.PointerEvent<HTMLButtonElement>){if(e.button!==0)return;e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId);void begin()}
 function updateLead<K extends keyof Lead>(key:K,value:Lead[K]){const d=currentDraft.current;if(!d)return;if(['business','area','phone'].includes(key)){setDuplicate(null);setConflict(false)}const lead={...d.lead,[key]:value};if(key==='timeline')lead.followUpAt=followDate(value as Timeline);void persist({...d,lead,pending:false})}
 async function newManual(){setNotice('');setDeleteConfirm(false);const d={id:crypto.randomUUID(),lead:blank(),visitAt:new Date().toISOString()};setError('');await persist(d);setPhase('review')}
 async function keepDraftAndCapture(){
  const d=currentDraft.current;if(!d)return;setBusy(true);try{await queueDraft(d);await clearDraft();currentDraft.current=null;setDraft(null);setQueued(await listQueued());setPhase('idle');setError('');setNotice('Visit saved as a draft. Find it in Visits.');setDeleteConfirm(false);setDuplicate(null);setConflict(false)}catch(e){fail(e)}finally{setBusy(false)}
 }
 async function discard(){try{if(currentDraft.current)await removeQueued(currentDraft.current.id);await clearDraft();listQueued().then(setQueued);currentDraft.current=null;setDraft(null);setPhase('idle');setError('');setNotice('Draft deleted.');setDeleteConfirm(false);setDuplicate(null);setConflict(false)}catch(e){fail(e)}}
 async function save(confirmExistingId?:string){
  let d=currentDraft.current;if(!d)return
  if(!d.visitAt){d={...d,visitAt:new Date().toISOString()};await persist(d)}
  setError('');setBusy(true)
  const l=d.lead;
  try{
   if((!l.business.trim()||!l.area.trim())&&!l.phone.trim())throw new Error('Add the café name and area, or the mobile number of a café you already visited.')
   if(l.timeline!=='None'&&!l.followUpAt)throw new Error('Choose a follow-up date and time.')
   if(!navigator.onLine){await queueDraft(d);await clearDraft();currentDraft.current=null;setDraft(null);setPhase('idle');setQueued(await listQueued());setNotice('Visit saved as a draft. Open Visits to save it when online.');return}
   if(!auth){setPanel('signin');return}
   const result=await api<{id:string;updated?:boolean}>('leads',{requestId:d.id,lead:l,visitAt:d.visitAt,confirmExistingId});setUpdated(!!result.updated)
   setSavedName(duplicate?.business||l.business||l.phone);await removeQueued(d.id);await clearDraft();setQueued(await listQueued());currentDraft.current=null;setDraft(null);setDuplicate(null);setConflict(false);setDeleteConfirm(false);setNotice('');setPhase('saved')
  }catch(e){if(e instanceof ApiError&&e.status===409&&e.data.duplicate){setDuplicate((e.data.existing as Match)||null);setConflict(!!e.data.conflict);setError(e.message)}else{fail(e);await persist({...d,pending:true})}}finally{setBusy(false)}
 }
 async function openHistory(){setPanel('history');setHistory([]);setError('');setBusy(true);try{setQueued(await listQueued());if(!navigator.onLine)return;const r=await api<{leads:SavedLead[]}>('leads');setHistory(r.leads)}catch(e){fail(e)}finally{setBusy(false)}}
 async function openQueued(d:Draft){if(currentDraft.current){setError('Finish or discard the active draft before opening another.');return}await persist(d);setPanel(null);setError('');setNotice('');setDeleteConfirm(false);setDuplicate(null);setConflict(false);if(d.audio)void parseAudio(d);else setPhase('review')}
 async function revisit(l:SavedLead){if(currentDraft.current){setError('Finish or keep your current visit as a draft first.');return}const d={id:crypto.randomUUID(),lead:{...blank(),business:l.business||'',area:l.area||'',owner:l.owner||'',phone:l.phone||''},visitAt:new Date().toISOString()};await persist(d);setDuplicate({id:l.id,business:l.business,area:l.area,owner:l.owner,phone:l.phone});setConflict(false);setPanel(null);setNotice('');setError('');setDeleteConfirm(false);setPhase('review')}
 async function notification(enable:boolean){setBusy(true);setError('');try{
  if(!('serviceWorker'in navigator)||!('PushManager'in window)||!('Notification'in window))throw new Error('Push is not supported here. On iPhone, install Fieldvoice on your Home Screen first.')
  if(!auth)throw new Error('Sign in first.')
  if(!import.meta.env.PROD)throw new Error('Enable push in the production build on HTTPS.')
  if(enable){const permission=await Notification.requestPermission();if(permission!=='granted')throw new Error('Notification permission was not granted.')}
  const registration=await Promise.race([navigator.serviceWorker.ready,new Promise<never>((_,reject)=>setTimeout(()=>reject(new Error('Service worker not ready. Reload and retry.')),8000))]);let sub=await registration.pushManager.getSubscription()
  if(enable){const {publicKey}=await api<{publicKey:string}>('push');sub=sub||await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:vapidBytes(publicKey)});await api('push',{subscription:sub.toJSON()});setPush(true)}
  else{await api('push',{subscription:null});await sub?.unsubscribe();setPush(false)}
 }catch(e){fail(e)}finally{setBusy(false)}}
 const micActive=phase==='recording'
 return <div className="app">
  <header className="top"><div className="brand select-none"><div className="brandmark"><AudioLines size={21}/></div><span>fieldvoice<span className="branddot">.</span></span></div><div className="top-actions"><button className="icon-btn" aria-label="Visits" disabled={phase==='processing'||phase==='recording'||extraRecording} onClick={openHistory}><History size={21}/></button><button className="icon-btn" aria-label="Settings" disabled={phase==='processing'||phase==='recording'||extraRecording} onClick={()=>{setPanel(auth?'settings':'signin');setError('')}}><Settings size={20}/></button></div></header>
  <main>
   <div className="connection"><span className={'status-dot '+(!online||authProblem?'offline':'')}/>{online?(auth?'Ready for your next visit':authChecked?(authProblem?'Connection unavailable':'Sign in once to get started'):'Connecting…'):'Offline · your visits are safe'}{!auth&&online&&authChecked&&<button className="text-link" onClick={()=>{setPanel('signin');setError('')}}>Sign in <ArrowUpRight size={14}/></button>}</div>
   {notice&&!panel&&<div className="notice" role="status"><Check size={17}/><span>{notice}</span><button aria-label="Dismiss" onClick={()=>setNotice('')}><X size={16}/></button></div>}
   {phase==='idle'||phase==='recording'?<section className="capture">
    <div className="hero-copy w-full"><h1>{micActive?'Listening…':'Record a visit'}</h1><p>{micActive?'Release when you are done.':'Speak in your own words. We’ll fill in the details.'}</p></div>
    <div className="record-guide"><b>What should I say?</b><p>“Sample Café, Vikas Nagar. Asha manager hain. Interested hain, kal 4 baje call karna hai. Demo chahiye.”</p><small>Say the café name, location, person you met and what happened. On a return visit, just say the café name + area or phone, and what changed.</small></div>
    <div className={'mic-area '+(micActive?'is-recording':'')}><div className="orbit orbit-outer"/><div className="orbit orbit-inner"/><div className="mic-shadow"/><button className="mic-button" aria-label={micActive?'Stop recording':'Hold to speak'} onPointerDown={pointerDown} onPointerUp={stop} onPointerCancel={stop} onLostPointerCapture={stop} onKeyDown={e=>{if((e.key===' '||e.key==='Enter')&&!e.repeat){e.preventDefault();void begin()}}} onKeyUp={e=>{if(e.key===' '||e.key==='Enter'){e.preventDefault();stop()}}} onBlur={stop} onContextMenu={e=>e.preventDefault()}>{micActive?<Square size={42} fill="currentColor"/>:<Mic size={55} strokeWidth={1.7}/>}</button></div>
    <div className="mic-caption"><strong>{micActive?'Recording · 0:'+String(seconds).padStart(2,'0'):'Hold to speak'}</strong><span>{micActive?'45 seconds maximum':'Hindi · Hinglish · English'}</span></div>
    <button className="manual" onClick={()=>{void newManual()}} disabled={micActive}><Plus size={18}/> Type instead</button>
    {queued.length>0&&<button className="manual" onClick={openHistory}><CloudOff size={17}/> {queued.length} saved {queued.length===1?'draft':'drafts'}</button>}

   </section>:phase==='processing'?<section className="center-state"><div className="state-icon"><LoaderCircle size={40} className="spin"/></div><h1>Filling your details…</h1><p role="status">Your editable visit form will open automatically.</p></section>:phase==='recover'&&draft?<section className="center-state"><div className="state-icon"><CloudOff size={40}/></div><h1>Recording saved</h1><p>{!online?'Connect to the internet to continue.':!auth?'Sign in to continue.':'We couldn’t fill the details yet. Your voice note is safe.'}</p>{error&&<div className="alert" role="alert">{error}</div>}<button className="primary" disabled={!online||busy} onClick={()=>auth?void parseAudio(draft):setPanel('signin')}>{auth?'Try again':'Sign in to continue'} <ArrowRight size={19}/></button><button className="manual" onClick={()=>{setError('');setPhase('review')}}>Enter details manually</button><button className="manual" disabled={busy} onClick={()=>void keepDraftAndCapture()}>Keep draft & record another</button></section>:phase==='review' &&draft?<section className="review">
    <div className="section-top"><button className="back" onClick={()=>void keepDraftAndCapture()} disabled={busy||extraRecording}><ChevronLeft size={19}/> Back to recording</button><span className="small-tag"><Check size={13}/> Draft saved</span></div>
    <h1>Check your visit</h1><p>Check the details, add anything missing, then save.</p>
    {draft.audio&&<div className="audio-box"><AudioLines size={23}/><div><b>Recording saved</b><small>{auth?'AI couldn’t fill this recording. You can enter details or retry.':'Sign in once to fill details.'}</small></div><button disabled={busy||!online} onClick={()=>auth?void parseAudio(draft):setPanel('signin')}>{auth?'Retry':'Sign in'} <ArrowRight size={15}/></button></div>}
    {!draft.audio&&<button className="secondary voice-add" disabled={busy} onClick={()=>extraRecording?stop():void begin(true)}>{extraRecording?<Square size={17}/>:<Mic size={17}/>} {extraRecording?'Stop recording · '+seconds+'s':'Add something by voice'}</button>}
    <fieldset className="form-card" disabled={busy||extraRecording}>
      <div className="form-section-heading"><div><strong>Where did you go?</strong><small>Café name + area, or an existing phone number.</small></div></div>
      <label>Café name<input value={draft.lead.business} maxLength={200} placeholder="e.g. Sample Café" onChange={e=>updateLead('business',e.target.value)}/></label>
      <label>Area / location<input value={draft.lead.area} maxLength={200} placeholder="e.g. Vikas Nagar, Lucknow" onChange={e=>updateLead('area',e.target.value)}/></label>
      <div className="form-section-heading separated"><div><strong>Who did you meet?</strong><small>Leave blank if you didn’t get their details.</small></div></div>
      <label>Person’s name and role <small>Optional</small><input value={draft.lead.owner} maxLength={200} placeholder="e.g. Asha, manager" onChange={e=>updateLead('owner',e.target.value)}/></label>
      <label>Their mobile number <small>Optional</small><input type="tel" inputMode="tel" value={draft.lead.phone} maxLength={40} placeholder="e.g. 10-digit mobile number" onChange={e=>updateLead('phone',e.target.value)}/></label>
      <div className="form-section-heading separated"><div><strong>How did the visit go?</strong><small>Only select what was actually discussed.</small></div></div>
      <label>Interested in our product or service?</label><div className="segments interest-segments">{([['Yes','Yes'],['No','No'],['Unknown','Not discussed']] as const).map(([x,label])=><button type="button" key={x} aria-pressed={draft.lead.interested===x} className={draft.lead.interested===x?'selected':''} onClick={()=>updateLead('interested',x)}>{label}</button>)}</div>
      <label>What did you discuss? <small>Optional</small><textarea rows={3} maxLength={1500} value={draft.lead.notes} placeholder="e.g. Wants a demo, asked for pricing, owner was unavailable…" onChange={e=>updateLead('notes',e.target.value)}/></label>
      <div className="form-section-heading separated"><div><strong>When should we contact them again?</strong><small>Choose a date only if there is a new next step.</small></div></div>
      <div className="segments follow-segments">{([['Today','Today'],['Tomorrow','Tomorrow'],['Custom','Pick date'],['None','Not planned']] as const).map(([x,label])=><button type="button" key={x} aria-pressed={draft.lead.timeline===x} className={draft.lead.timeline===x?'selected':''} onClick={()=>updateLead('timeline',x)}>{label}</button>)}</div>
      {draft.lead.timeline!=='None'&&<><label>Next contact date and time<input type="datetime-local" value={localDateTime(draft.lead.followUpAt)} onChange={e=>updateLead('followUpAt',e.target.value?new Date(e.target.value).toISOString():'')}/></label><small className="hint">{push?'You will receive a reminder when scheduled.':'Optional: turn on reminders in Settings.'}</small></>}
    </fieldset>
    {duplicate&&<div className="duplicate-card"><b>Returning visit · {duplicate.business}</b><p>{duplicate.area}{duplicate.owner?' · '+duplicate.owner:''}</p><small>{duplicate.phone}</small><p>Save to the same café. Previous visits stay; this visit is added to its history.</p></div>}
    <button className="primary save-visit" disabled={busy||extraRecording||conflict} onClick={()=>void save(duplicate?.id)}>{busy?<LoaderCircle className="spin" size={20}/>:<Check size={20}/>} {duplicate?'Save this visit':online?'Save visit':'Save for later'} <ArrowRight size={19}/></button>
    <div className="draft-actions">{deleteConfirm?<div className="delete-confirm"><p>Delete this unsaved visit and recording? It cannot be recovered.</p><button onClick={()=>setDeleteConfirm(false)}>Keep draft</button><button className="danger-text" onClick={()=>void discard()}>Delete draft</button></div>:<button className="danger-text" disabled={busy||extraRecording} onClick={()=>setDeleteConfirm(true)}>Delete draft</button>}</div>
   </section>:phase==='saved'?<section className="center-state"><div className="state-icon"><Check size={46}/></div><h1>{updated?'Visit added':'Visit saved'}</h1><p><b>{savedName}</b> {updated?'has a new visit in its history.':'is saved. You can move on to the next café.'}</p><button className="primary" onClick={()=>{setPhase('idle');setError('')}}><Plus size={20}/> Record next visit <ArrowRight size={18}/></button><button className="manual" onClick={openHistory}>View visits</button></section>:null}
   {error&&!panel&&phase!=='recover'&&<div role="alert" className="alert"><span>{error}</span><button aria-label="Dismiss message" onClick={()=>setError('')}><X size={17}/></button></div>}
  </main>
  <footer><span><Lock size={13}/> Fieldvoice · v2.4</span></footer>
  {panel&&<div className="overlay" onClick={()=>setPanel(null)}><aside className="drawer" role="dialog" aria-modal="true" aria-label={panel==='signin'?'Sign in':panel==='settings'?'Settings':'Visits'} onClick={e=>e.stopPropagation()}><div className="drawer-handle"/><div className="drawer-title"><h2>{panel==='signin'?'Sign in':panel==='settings'?'Settings':'Visits'}</h2><button className="icon-btn" aria-label="Close" onClick={()=>setPanel(null)}><X size={22}/></button></div>
  {panel==='signin'?<div className="signin-panel">
    <div className="signin-symbol"><Lock size={27}/></div><h3>Welcome to Fieldvoice</h3><p>Enter the team code once on this phone. You can record visits after that without signing in again for 30 days.</p>
    <form onSubmit={unlock}><label>Team code<div className="password-field"><input type={showCode?'text':'password'} autoComplete="current-password" placeholder="Enter your team code" value={code} onChange={e=>setCode(e.target.value)} required/><button type="button" onClick={()=>setShowCode(!showCode)}>{showCode?'Hide':'Show'}</button></div></label><button className="primary" disabled={busy||!code.trim()}>{busy?'Signing in…':'Continue'} <ArrowRight size={18}/></button></form>
    <button className="help-link" onClick={()=>setCodeHelp(!codeHelp)}>Where do I get a team code?</button>{codeHelp&&<p className="signin-help">Ask your team owner for the shared code. Team owners set APP_ACCESS_CODE in their hosting environment. You do not need an Airtable token or Gemini key here.</p>}
  </div>:panel==='settings'?<>
  <div className="settings-card"><Check size={21}/><div><b>Signed in</b><p>You are ready to record visits.</p></div></div>
  <div className="settings-card"><Bell size={22}/><div><b>Visit reminders</b><p>{push?'Notifications are on.':'Get a notification when it is time to contact a café again.'}</p></div><button className={'switch '+(push?'on':'')} role="switch" aria-checked={push} aria-label="Visit reminder notifications" disabled={busy} onClick={()=>void notification(!push)}><span/></button></div>
  <div className="settings-card"><Plus size={22}/><div><b>Add to home screen</b><p>Android: browser menu → Install app. iPhone: Safari Share → Add to Home Screen.</p></div></div>
  </>:<>{queued.length>0&&<><div className="queue-heading">Saved drafts · {queued.length}</div>{queued.map(d=><button className="lead-row queue-row" key={d.id} onClick={()=>void openQueued(d)}><div><h3>{d.lead.business||'Untitled visit'}</h3><p>{d.lead.area||'Voice recording'} · Not saved to CRM yet</p></div><ArrowRight size={18}/></button>)}</>}{busy?<div className="loading"><LoaderCircle className="spin"/> Loading visits…</div>:history.length?history.map(l=><article className="lead-row" key={l.id}><div><h3>{l.business}</h3><p>{l.area}{l.owner?' · '+l.owner:''}</p><small>{timeLabel(l.followUpAt)}{l.status?' · '+l.status:''}</small></div><button className="revisit-btn" onClick={()=>void revisit(l)}><Plus size={15}/> New visit</button></article>):<p className="empty">{auth?'No visits saved on this device yet.':'Sign in to see saved visits.'}</p>}</>}
  {error&&<div className="alert" role="alert">{error}</div>}</aside></div>}
 </div>
}
createRoot(document.getElementById('root')!).render(<App/>)
