import {readQuizZip} from './quiz-zip.js';
import {QuizMediaImage} from './quiz-media.jsx';
import {JoinQrCard,JoinQrButton,playerJoinUrl} from './join-qr.jsx';
import React,{useEffect,useRef,useState,useMemo,useCallback} from 'react';
import {Zap,Monitor,Users,Settings,ArrowLeft,ArrowRight,Camera,Crown,Trophy,Lock,Check,RefreshCw,Eye,Copy,Volume2,VolumeX,Maximize,Play,Plus,Trash2,GripVertical,ChevronUp,ChevronDown,X,Image,SkipForward,Timer as TimerIcon} from 'lucide-react';

const home=()=>location.assign(location.pathname);
const codeOf=s=>s.trim().toUpperCase();
const initialParams=new URLSearchParams(location.search);
const initialCode=initialParams.get('quiz')||'';
const initialView=initialParams.get('view')||'player';
const fragment=new URLSearchParams(location.hash.slice(1));
const initialDisplayToken=fragment.get('key');
const sessionKey=(role,code)=>'ffv2:'+role+':'+code;
function readSession(role,code){try{return localStorage.getItem(sessionKey(role,code))}catch{return null}}
function storeSession(role,code,token){try{localStorage.setItem(sessionKey(role,code),token)}catch{}}
function removeSession(role,code){try{localStorage.removeItem(sessionKey(role,code))}catch{}}
const roleLink=(code,view,key)=>location.origin+location.pathname+'?quiz='+encodeURIComponent(code)+(view==='player'?'':'&view='+view)+(key?'#key='+encodeURIComponent(key):'');
async function call(action,p={}){
 const response=await fetch('/api/quiz',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,...p})});
 let data;try{data=await response.json()}catch{throw new Error('Quiz API unavailable. Check the Vercel preview deployment and server setup.')}
 if(!response.ok||data.error)throw new Error(data.error||'Request failed.');
 return data;
}
const blankQuestion=()=>({question_type:'text',question_text:'',question_image:null,answer_type:'text',answer_text:'',answer_image:null,seconds:15,points:1});
const initial=(n='?')=>n.trim().split(/\s+/).slice(0,2).map(x=>x[0]).join('').toUpperCase();
const formatTime=n=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
const activePhase=s=>s?.phase==='answering';
const isVirtual=p=>/^simulated-avatars\/(miguel|sofia|jasmine|paolo|bianca|gabriel|kyla)\.jpg$/.test(p?.photo||'');
const revealPhase=s=>['correct','revealed'].includes(s?.phase);
const endPhase=s=>['correct','revealed','skipped'].includes(s?.phase);
const sortPlayers=ps=>[...ps].sort((a,b)=>b.points-a.points||a.name.localeCompare(b.name));
const rankOf=(ps,p)=>ps.findIndex(v=>v.points===p.points)+1;

function Header({children}){return <header className="q-header"><div className="brand"><Zap/> FASTEST FINGER</div>{children}</header>}
function Back({onClick=home}){return <button className="back" onClick={onClick}><ArrowLeft/> Back</button>}
export function Landing({onMode}){
 const [page,setPage]=useState('home');
 return <main className="shell"><Header><span className="live-tag"><i/> GAME SHOW BUZZER</span></Header><section className="hero">
 <div className="eyebrow">THE ULTIMATE QUIZ CHALLENGE</div><h1>Who has the<br/><em>fastest finger?</em></h1><p className="lead">Think fast. Buzz first. Answer correctly.</p>
 {page==='home'?<div className="hero-actions q-home-actions"><button className="primary" onClick={()=>setPage('host')}><Monitor size={18}/> Host a game</button><button className="secondary" onClick={()=>setPage('join')}><Users size={18}/> Join a game</button><button className="secondary" onClick={()=>onMode('admin')}><Settings size={18}/> Manage questionnaires</button></div>:<div className="mode-choices"><button className="mode-card" onClick={()=>onMode(page==='host'?'hostQuiz':'joinQuiz')}><Trophy/><b>Quiz game</b><span>Questions, correct answers, steals & points</span></button><button className="mode-card" onClick={()=>onMode(page==='host'?'classic':'classicJoin')}><Zap/><b>Classic buzzer</b><span>The original quick-response challenge</span></button><button className="back" onClick={()=>setPage('home')}><ArrowLeft/> Back</button></div>}
 </section><footer>FASTEST FINGER <span>BUILT FOR BIG GAME MOMENTS</span></footer></main>
}
async function encodeImage(file,max=1800){
 if(!file||!['image/jpeg','image/png','image/webp'].includes(file.type))throw new Error('Choose a JPEG, PNG or WebP image.');
 if(file.size>20*1024*1024)throw new Error('Choose an image under 20 MB.');
 const url=URL.createObjectURL(file);
 try{
  const img=new window.Image();img.src=url;await img.decode();
  if(!img.naturalWidth||!img.naturalHeight)throw new Error('Invalid image.');
  const scale=Math.min(1,max/Math.max(img.naturalWidth,img.naturalHeight));
  const c=document.createElement('canvas');c.width=Math.max(1,Math.round(img.naturalWidth*scale));c.height=Math.max(1,Math.round(img.naturalHeight*scale));
  const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(img,0,0,c.width,c.height);
  let data=c.toDataURL('image/jpeg',.9);
  if(data.length>2600000)data=c.toDataURL('image/jpeg',.65);
  if(data.length>2600000)throw new Error('Image is too large. Reduce its resolution.');
  return data;
 }finally{URL.revokeObjectURL(url)}
}
function Media({q,answer=false,compact=false}){
 if(!q)return null;
 const prefix=answer?'answer':'question', type=q[prefix+'_type'],txt=q[prefix+'_text'],url=q[prefix+'_url'];
 return <div className={'quiz-media '+(compact?'compact':'')+' '+(type==='text'?'text-only':'')}>
 {type!=='image'&&txt&&<div className="media-text">{txt}</div>}
 {type!=='text'&&(url?<QuizMediaImage url={url} alt={answer?'Answer image':'Question image'}/>:<div className="media-missing"><Image/> Image unavailable</div>)}
 </div>
}
function QuestionEditor({question,onChange,token,onError,onUpload,locked=false}){
 const [uploading,setUploading]=useState('');
 async function upload(e,key){
  const f=e.target.files?.[0];e.target.value='';if(!f)return;
  setUploading(key);onUpload(true);onError('');
  try{const image=await encodeImage(f);const out=await call('upload_question',{token,image});onChange({...question,[key+'_image']:out.path,[key+'_url']:out.url});}catch(err){onError(err.message)}finally{setUploading('');onUpload(false)}
 }
 return <div className="question-editor">
 {['question','answer'].map(prefix=><section key={prefix} className={'editor-section '+prefix}><h3>{prefix==='question'?'Question':'Answer reveal'}</h3>
 <div className="q-segments">{['text','image','both'].map(t=><button type="button" key={t} className={question[prefix+'_type']===t?'selected':''} disabled={!!uploading||locked} onClick={()=>onChange({...question,[prefix+'_type']:t})}>{t==='both'?'Text + image':t}</button>)}</div>
 {question[prefix+'_type']!=='image'&&<textarea rows={3} maxLength={2000} value={question[prefix+'_text']||''} disabled={!!uploading||locked} onChange={e=>onChange({...question,[prefix+'_text']:e.target.value})} placeholder={prefix==='question'?'Enter question…':'Enter correct answer…'}/>}
 {question[prefix+'_type']!=='text'&&<><label className="upload q-upload"><Camera/>{uploading===prefix?'Uploading…':question[prefix+'_image']?'Replace image':'Upload image'}<input type="file" accept="image/jpeg,image/png,image/webp" disabled={!!uploading||locked} onChange={e=>upload(e,prefix)}/></label>{question[prefix+'_url']&&<img className="editor-image" src={question[prefix+'_url']} alt={prefix+' preview'}/>}</>}
 </section>)}
 <div className="q-field-row"><label>ANSWERING TIME (SECONDS)<input type="number" min="1" max="300" value={question.seconds} disabled={!!uploading||locked} onChange={e=>onChange({...question,seconds:e.target.value})}/></label><label>POINTS<input type="number" min="1" max="1000" value={question.points} disabled={!!uploading||locked} onChange={e=>onChange({...question,points:e.target.value})}/></label></div>
 </div>
}
function Admin(){
 const [token,setToken]=useState(()=>sessionStorage.getItem('ff_admin_v2')||''),[pin,setPin]=useState(''),[quizzes,setQuizzes]=useState([]),[draft,setDraft]=useState(null),[idx,setIdx]=useState(0),[busy,setBusy]=useState(false),[error,setError]=useState(''),[preview,setPreview]=useState(''),[drag,setDrag]=useState(null),[dirty,setDirty]=useState(false),[uploading,setUploading]=useState(false),[importStatus,setImportStatus]=useState(''),[notice,setNotice]=useState(''),[importSeconds,setImportSeconds]=useState(5);
 async function load(t=token){const r=await call('library',{token:t});setQuizzes(r.quizzes)}
 useEffect(()=>{if(token)load().catch(e=>{setError(e.message);setToken('');sessionStorage.removeItem('ff_admin_v2')})},[token]);
 useEffect(()=>{if(!dirty)return;const f=e=>{e.preventDefault();e.returnValue=''};window.addEventListener('beforeunload',f);return()=>window.removeEventListener('beforeunload',f)},[dirty]);
 async function login(e){e.preventDefault();setBusy(true);setError('');try{const r=await call('login',{pin});sessionStorage.setItem('ff_admin_v2',r.token);setToken(r.token);setPin('')}catch(e){setError(e.message)}finally{setBusy(false)}}
 async function logout(){try{await call('logout',{token})}catch{}sessionStorage.removeItem('ff_admin_v2');setToken('');setDraft(null);setDirty(false)}
 function edit(q){if(dirty&&!confirm('Discard unsaved changes?'))return;setDraft(structuredClone(q));setIdx(0);setDirty(false);setPreview('')}
 function change(q){setDraft(q);setDirty(true)}
 function move(from,to){if(to<0||to>=draft.questions.length||from===to)return;let qs=[...draft.questions];const [question]=qs.splice(from,1);qs.splice(to,0,question);change({...draft,questions:qs});setIdx(to)}
 async function save(){setBusy(true);setError('');try{await call('save_quiz',{token,...draft});setDirty(false);setDraft(null);await load()}catch(e){setError(e.message)}finally{setBusy(false)}}
 async function importZip(e){
  const file=e.target.files?.[0];e.target.value='';if(!file||busy||uploading)return;
  const seconds=Number(importSeconds);if(!Number.isInteger(seconds)||seconds<1||seconds>300){setError('Set the import timer between 1 and 300 seconds.');return}
  setUploading(true);setBusy(true);setError('');setNotice('');setImportStatus('Checking image pairs…');
  let saved=false;
  try{
   const {title,pairs}=await readQuizZip(file);
   if(!confirm('Import "'+title+'" with '+pairs.length+' questions, '+seconds+' seconds and 1 point each?'))return;
   let done=0;
   const upload=async blob=>{
    const image=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(Error('Could not read image.'));reader.readAsDataURL(blob)});
    const out=await call('upload_question',{token,image});
    setImportStatus('Uploading images: '+(++done)+' / '+(pairs.length*2));return out.path
   };
   const questions=[];
   for(const pair of pairs){
    const results=await Promise.allSettled([upload(pair.a),upload(pair.b)]);
    if(results.some(x=>x.status==='rejected'))throw results.find(x=>x.status==='rejected').reason;
    questions.push({question_type:'image',question_text:'',question_image:results[0].value,answer_type:'image',answer_text:'',answer_image:results[1].value,seconds,points:1})
   }
   setImportStatus('Saving questionnaire…');
   await call('save_quiz',{token,title,questions});saved=true;
   await load();setNotice('Imported "'+title+'" — '+questions.length+' questions, '+seconds+' seconds each.');
  }catch(err){setError(saved?'Questionnaire was saved, but the library could not refresh. Reload the page.':'Import failed: '+err.message+' No questionnaire was created.')}
  finally{setUploading(false);setBusy(false);setImportStatus('')}
 }
 async function replaceZip(e){
  const file=e.target.files?.[0];e.target.value='';if(!file||busy||uploading||!draft?.id||dirty)return;
  const before=structuredClone(draft);
  setUploading(true);setBusy(true);setError('');setNotice('');setImportStatus('Checking replacement images…');
  let saved=false;
  try{
   const {pairs}=await readQuizZip(file),existing=before.questions.length,extra=pairs.length-existing;
   if(extra<0)throw Error('ZIP contains fewer image pairs than the saved questionnaire.');
   if(before.questions.some(q=>!['image','both'].includes(q.question_type)||!['image','both'].includes(q.answer_type)))throw Error('Bulk image replacement requires existing question and answer images in every question.');
   if(!confirm('Replace '+existing+' question/answer image pairs in saved order for "'+before.title+'"?'+(extra?' Append '+extra+' new questions at 5 seconds and 1 point each?':'')+' Existing timers, points and order will be retained.'))return;
   let done=0;
   const upload=async blob=>{
    const image=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(Error('Could not read image.'));reader.readAsDataURL(blob)});
    const out=await call('upload_question',{token,image});setImportStatus('Uploading replacement images: '+(++done)+' / '+(pairs.length*2));return out.path;
   };
   const questions=[];
   for(let i=0;i<pairs.length;i++){
    const pair=pairs[i],results=await Promise.allSettled([upload(pair.a),upload(pair.b)]);
    if(results.some(x=>x.status==='rejected'))throw results.find(x=>x.status==='rejected').reason;
    const old=before.questions[i],next=old?{...old}:{...blankQuestion(),question_type:'image',answer_type:'image',seconds:5,points:1};
    const {question_url,answer_url,...fields}=next;
    questions.push({...fields,question_image:results[0].value,answer_image:results[1].value})
   }
   setImportStatus('Updating saved questionnaire…');
   await call('save_quiz',{token,id:before.id,updated_at:before.updated_at,title:before.title,questions});saved=true;
   setDraft(null);setDirty(false);await load();
   setNotice('Updated "'+before.title+'" — replaced '+existing+' image pairs'+(extra?' and added '+extra+' questions':'')+'.');
  }catch(err){setError(saved?'Questionnaire was saved, but the library could not refresh. Reload the page.':'Replacement failed: '+err.message+' The original questionnaire was not changed.')}
  finally{setUploading(false);setBusy(false);setImportStatus('')}
 }
 async function del(q){if(!confirm('Delete "'+q.title+'"? Active game snapshots will be preserved.'))return;setBusy(true);try{await call('delete_quiz',{token,id:q.id});await load()}catch(e){setError(e.message)}finally{setBusy(false)}}
 if(!token)return <main className="shell"><Header/><section className="panel"><Back/><Lock color="#f6b638"/><h1>Admin access</h1><p>Enter the administrator PIN to manage questionnaires.</p><form onSubmit={login}><label>ADMIN PIN<input type="password" inputMode="numeric" autoComplete="off" value={pin} onChange={e=>setPin(e.target.value)} required minLength={6} maxLength={12}/></label><button className="primary full" disabled={busy}>{busy?'Checking…':'Unlock'}</button></form>{error&&<p className="error">{error}</p>}</section></main>;
 return <main className="q-shell"><Header><button className="secondary small" onClick={()=>{if(!uploading&&(!dirty||confirm('Discard unsaved changes?')))logout()}}>Lock editor</button></Header><section className="q-admin">
 <Back onClick={()=>{if(uploading)return;draft?(!dirty||confirm('Discard unsaved changes?'))&&(setDraft(null),setDirty(false)):home()}}/>
 {error&&<div className="q-error" role="alert">{error}</div>}
 {notice&&<p role="status">{notice}</p>}{importStatus&&<p role="status">{importStatus}</p>}
 {!draft?<><div className="q-title-row"><div><h1>Questionnaire library</h1><p>Reusable quiz sets for any room.</p></div><button className="primary" disabled={busy} onClick={()=>edit({title:'',questions:[blankQuestion()]})}><Plus size={17}/> Create questionnaire</button></div><div className="q-field-row"><label>IMPORT TIMER (SECONDS)<input type="number" min="1" max="300" value={importSeconds} disabled={busy} onChange={e=>setImportSeconds(e.target.value)}/></label><label className="upload"><Image size={18}/> Import ZIP of image pairs<input type="file" accept=".zip,application/zip" disabled={busy} onChange={importZip}/></label></div><p className="muted">Pair images by filename: 1_a.png (question), 1_b.png (answer). Imports 1 point per question.</p><div className="library-list">{quizzes.map(q=><article key={q.id}><div><h3>{q.title}</h3><span>{q.questions.length} questions</span></div><button className="secondary small" disabled={busy} onClick={()=>edit(q)}>Edit</button><button className="secondary small" disabled={busy} aria-label={'Duplicate '+q.title} onClick={()=>{edit({title:q.title+' (copy)',questions:structuredClone(q.questions)})}}><Copy size={15}/></button><button className="danger small" disabled={busy} aria-label={'Delete '+q.title} onClick={()=>del(q)}><Trash2 size={15}/></button></article>)}{!quizzes.length&&<p className="empty-hint">No questionnaires yet. Create your first quiz.</p>}</div></>:<>
 <div className="q-title-row"><div><h1>{draft.id?'Edit questionnaire':'New questionnaire'}</h1><span className="muted">{draft.questions.length} questions {dirty?'· Unsaved changes':''}</span></div><button className="primary" disabled={busy||uploading||!draft.title.trim()} onClick={save}><Check size={17}/> {busy?'Saving…':'Save questionnaire'}</button></div>
 {draft.id&&<><label className="upload"><Image size={18}/> Replace / append images from ZIP<input type="file" accept=".zip,application/zip" disabled={busy||uploading||dirty} onChange={replaceZip}/></label><p className="muted">Replace image pairs in saved order; extra pairs are appended at 5 seconds and 1 point. Save or discard other edits first.</p></>}<label>QUESTIONNAIRE TITLE<input maxLength={100} value={draft.title} disabled={uploading} onChange={e=>change({...draft,title:e.target.value})} placeholder="e.g. Christmas Party Trivia"/></label>
 <div className="editor-grid"><aside className="question-list"><h3>Questions</h3>{draft.questions.map((q,i)=><div className={'q-list-item '+(i===idx?'chosen':'')} key={i} draggable={!uploading} onDragStart={()=>setDrag(i)} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();if(!uploading&&drag!==null)move(drag,i);setDrag(null)}}><GripVertical size={15}/><button className="q-list-select" disabled={uploading} onClick={()=>setIdx(i)}>{i+1}. {q.question_text?.slice(0,30)||'Image question'}</button><button className="icon-btn" aria-label="Move up" disabled={uploading||i===0} onClick={()=>move(i,i-1)}><ChevronUp size={15}/></button><button className="icon-btn" aria-label="Move down" disabled={uploading||i===draft.questions.length-1} onClick={()=>move(i,i+1)}><ChevronDown size={15}/></button></div>)}<button className="secondary full" disabled={uploading||draft.questions.length>=100} onClick={()=>{change({...draft,questions:[...draft.questions,blankQuestion()]});setIdx(draft.questions.length)}}><Plus size={15}/> Add question</button></aside>
 <div>{draft.questions[idx]?<><div className="q-title-row"><h2>Question {idx+1}</h2><button className="danger small" disabled={uploading} onClick={()=>{if(!confirm('Remove this question from the draft?'))return;change({...draft,questions:draft.questions.filter((_,i)=>i!==idx)});setIdx(Math.max(0,idx-1))}}><Trash2 size={15}/> Delete</button></div><QuestionEditor key={idx} question={draft.questions[idx]} token={token} onError={setError} onUpload={setUploading} locked={uploading} onChange={q=>change({...draft,questions:draft.questions.map((v,i)=>i===idx?q:v)})}/><div className="q-field-row"><button className="secondary" disabled={uploading} onClick={()=>setPreview('question')}><Eye size={17}/> Preview question</button><button className="secondary" disabled={uploading} onClick={()=>setPreview('answer')}><Eye size={17}/> Preview answer</button></div></>:<p>Add a question to begin.</p>}</div></div>
 {preview&&draft.questions[idx]&&<div className="crop-backdrop" onClick={()=>setPreview('')}><section className="q-preview-dialog" onClick={e=>e.stopPropagation()}><button className="secondary small" onClick={()=>setPreview('')}><X/> Close</button><Media q={draft.questions[idx]} answer={preview==='answer'}/></section></div>}
 </>}
 </section></main>
}
function HostSetup({onSession}){
 const [quizzes,setQuizzes]=useState([]),[quiz,setQuiz]=useState(''),[order,setOrder]=useState('ordered'),[sound,setSound]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState('');
 useEffect(()=>{call('catalog').then(r=>{setQuizzes(r.quizzes);setQuiz(r.quizzes.find(q=>q.count>0)?.id||'')}).catch(e=>setError(e.message))},[]);
 async function create(){setBusy(true);setError('');try{const r=await call('create',{quiz_id:quiz,order,sound});onSession('host',r.code,r.token)}catch(e){setError(e.message)}finally{setBusy(false)}}
 return <main className="shell"><Header/><section className="panel"><Back/><h1>Host a quiz.</h1><label>QUESTIONNAIRE<select value={quiz} onChange={e=>setQuiz(e.target.value)}><option value="">Select a questionnaire</option>{quizzes.map(q=><option key={q.id} value={q.id} disabled={!q.count}>{q.title} ({q.count} questions)</option>)}</select></label>{!quizzes.length&&!error&&<p>Create a questionnaire in Manage Questionnaires first.</p>}<label>QUESTION ORDER<select value={order} onChange={e=>setOrder(e.target.value)}><option value="ordered">Saved order</option><option value="random">Randomized order</option></select></label><label className="q-check"><input type="checkbox" checked={sound} onChange={e=>setSound(e.target.checked)}/> Enable sound effects</label><p className="muted">Up to 10 players · Questions on host and audience display only.</p><button className="primary full" disabled={!quiz||busy} onClick={create}>{busy?'Creating…':'Create game room'}</button>{error&&<p className="error">{error}</p>}</section></main>
}
function Join({onSession,CropDialog}){
 const [code,setCode]=useState(initialCode),[name,setName]=useState(''),[photo,setPhoto]=useState(null),[photoPreview,setPhotoPreview]=useState(''),[source,setSource]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 useEffect(()=>{if(!photo){setPhotoPreview('');return}const u=URL.createObjectURL(photo);setPhotoPreview(u);return()=>URL.revokeObjectURL(u)},[photo]);
 async function join(){
  const c=codeOf(code);if(c.length!==5||!name.trim()){setError('Enter your name and five-character room code.');return}
  setBusy(true);setError('');try{
   const existing=readSession('player',c);if(existing){try{await call('state',{code:c,token:existing});onSession('player',c,existing);return}catch{removeSession('player',c)}}
   const r=await call('join',{code:c,name:name.trim()});
   storeSession('player',c,r.token);
   let warning='';
   if(photo)try{const image=await encodeImage(photo,512);await call('upload_photo',{code:c,token:r.token,image})}catch(e){warning='Joined, but the photo could not be saved: '+e.message}
   onSession('player',c,r.token,warning);
  }catch(e){setError(e.message)}finally{setBusy(false)}
 }
 return <main className="shell"><Header/><section className="panel"><Back/><div className="eyebrow">PLAYER CHECK-IN</div><h1>Join the quiz.</h1><label>ROOM CODE<input maxLength={5} value={code} onChange={e=>setCode(codeOf(e.target.value))}/></label><label>YOUR NAME<input maxLength={24} value={name} onChange={e=>setName(e.target.value)}/></label><label className="upload"><Camera/>{photo?'Change cropped photo':'Add your profile photo (optional)'}<input type="file" accept="image/*" onChange={e=>{const f=e.target.files?.[0];if(f&&f.size<=20*1024*1024)setSource(f);else if(f)setError('Choose a photo under 20 MB.');e.target.value=''}}/></label>{photoPreview&&<div className="join-photo-preview"><img src={photoPreview} alt="Profile preview"/>Cropped profile photo</div>}<button className="primary full" disabled={busy} onClick={join}>{busy?'Joining…':'Enter game room'}</button>{error&&<p className="error">{error}</p>}</section>{source&&<CropDialog file={source} onCancel={()=>setSource(null)} onApply={f=>{setPhoto(f);setSource(null)}}/>}</main>
}
function useRoom(db,session){
 const [state,setState]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[offset,setOffset]=useState(0),[connected,setConnected]=useState(false),[audioDisplay,setAudioDisplay]=useState(false);
 const current=useRef(null),pending=useRef(false),channelRef=useRef(null),mounted=useRef(true),seq=useRef(0),applied=useRef(0);
 const apply=useCallback((s,order,sent)=>{
  if(!mounted.current)return;
  if(s.revision<(current.current?.revision??-1)||(s.revision===current.current?.revision&&order<applied.current))return;
  applied.current=Math.max(applied.current,order);current.current=s;setState(s);setOffset(Date.parse(s.server_now)-(sent+Date.now())/2);setError('');
 },[]);
 const refresh=useCallback(async()=>{if(pending.current)return;pending.current=true;const n=++seq.current,start=Date.now();try{const r=await call('state',{code:session.code,token:session.token});apply(r,n,start)}catch(e){if(mounted.current)setError(e.message)}finally{pending.current=false}},[session.code,session.token,apply]);
 useEffect(()=>{
  mounted.current=true;refresh();const timer=setInterval(refresh,2000);
  let channel;
  if(db){channel=db.channel('ffv2-'+session.code,{config:{presence:{key:crypto.randomUUID()}}}).on('postgres_changes',{event:'*',schema:'public',table:'ffv2_signals',filter:'code=eq.'+session.code},refresh).on('presence',{event:'sync'},()=>setAudioDisplay(Object.values(channel.presenceState()).flat().some(p=>p.role==='display'&&p.audioReady))).subscribe(status=>{setConnected(status==='SUBSCRIBED');if(status==='SUBSCRIBED'){channel.track({role:session.role,audioReady:false});refresh()}});channelRef.current=channel}
  return()=>{mounted.current=false;clearInterval(timer);if(channel)db.removeChannel(channel);channelRef.current=null}
 },[db,session.code,session.role,refresh]);
 async function action(act,p={}){
  if(busy)return;setBusy(true);setError('');const n=++seq.current,start=Date.now();
  try{const r=await call(act,{code:session.code,token:session.token,revision:current.current?.revision,idx:current.current?.idx,attempt:current.current?.attempt,...p});apply(r,n,start)}
  catch(e){setError(e.message);await refresh()}finally{setBusy(false)}
 }
 const trackAudio=ready=>channelRef.current?.track({role:session.role,audioReady:ready});
 return {state,error,busy,action,offset,connected,audioDisplay,trackAudio};
}
const soundNotes={
 question:[[523,0,.10],[784,.11,.16]],buzz:[[440,0,.09,'square'],[660,.09,.16,'triangle']],
 tick:[[1100,0,.055,'sine']],timeout:[[740,0,.17,'square'],[370,.19,.45]],
 correct:[[523,0,.14],[659,.13,.14],[784,.26,.14],[1047,.39,.48],[1319,.39,.4]],
 steal:[[190,0,.28,'sawtooth'],[130,.3,.38,'sawtooth']],
 reveal:[[262,0,.11],[330,.12,.11],[392,.24,.11],[523,.36,.11],[659,.48,.11],[784,.6,.5],[1047,.6,.5]],
 finish:[[523,0,.14],[523,.17,.14],[659,.34,.2],[784,.6,.18],[1047,.83,.65],[1319,.83,.6]]
};
function useSound(role,state,left,audioDisplay,trackAudio){
 const [ready,setReady]=useState(false);const ctx=useRef(null),last=useRef(null),lastTick=useRef(null);
 const source=state?.settings?.audio||'mute',volume=(state?.settings?.volume??80)/100;
 const should=ready&&(source==='both'||(source==='host'&&role==='host')||(source==='tv'&&(role==='display'||role==='host'&&!audioDisplay)));
 function play(name,force=false){
  const audio=ctx.current;if(!audio||audio.state!=='running'||(!force&&!should))return;
  const time=audio.currentTime+.025;
  for(const [f,start,duration,type] of soundNotes[name]||[]){
   const o=audio.createOscillator(),g=audio.createGain();o.type=type||'triangle';o.frequency.value=f;
   const peak=Math.max(.0002,.12*volume);g.gain.setValueAtTime(.0001,time+start);g.gain.exponentialRampToValueAtTime(peak,time+start+.009);g.gain.exponentialRampToValueAtTime(.0001,time+start+duration);o.connect(g);g.connect(audio.destination);o.start(time+start);o.stop(time+start+duration+.02);
  }
 }
 async function enable(){
  try{if(!ctx.current)ctx.current=new (window.AudioContext||window.webkitAudioContext)();await ctx.current.resume();setReady(true);trackAudio(true)}catch{}
 }
 useEffect(()=>{if(ready&&role==='display')trackAudio(true)},[ready,role,state?.revision]);
 useEffect(()=>{
  if(!state)return;
  const prev=last.current;last.current=state;
  if(!prev)return;
  if(state.phase==='finished'&&prev.phase!=='finished')play('finish');
  else if(state.phase==='correct'&&prev.phase!=='correct')play('correct');
  else if(state.phase==='revealed'&&prev.phase!=='revealed')play('reveal');
  else if(state.phase==='answering'&&state.attempt!==prev.attempt)play('buzz');
  else if(state.idx!==prev.idx&&state.phase==='live')play('question');
  else if(state.blocked.length>prev.blocked.length)play('steal');
 },[state?.revision]);
 useEffect(()=>{
  if(!state||state.phase!=='answering'){lastTick.current=null;return}
  const k=state.attempt+':'+left;
  if(lastTick.current===k)return;lastTick.current=k;
  if(left===0)play('timeout');else if(left<=5)play('tick')
 },[state?.attempt,state?.phase,left]);
 useEffect(()=>()=>{ctx.current?.close().catch(()=>{})},[]);
 return {ready,enable,preview:async name=>{await enable();play(name,true)}}
}
function Avatar({p,crowned=false,locked=false,large=false}){return <div className={'q-avatar '+(large?'large ':'')+(crowned?'crowned ':'')+(locked?'locked':'')}><div className="q-avatar-inner">{p?.photo_url?<img src={p.photo_url} alt={p.name}/>:<span>{p?initial(p.name):<Users size={large?36:23}/>}</span>}</div>{crowned&&<div className="q-crown"><Crown size={16}/></div>}{locked&&<div className="q-lock"><Lock size={13}/></div>}</div>}
function ScoreCount({value,award=0,identity}){
 const [shown,setShown]=useState(value);
 useEffect(()=>{
  if(!award){setShown(value);return}
  const from=Math.max(0,value-award),started=performance.now();
  setShown(from);
  let frame=0;
  const tick=now=>{
   const progress=Math.min(1,(now-started)/950),eased=1-Math.pow(1-progress,3);
   setShown(Math.min(value,Math.round(from+(value-from)*eased)));
   if(progress<1)frame=requestAnimationFrame(tick);
  };
  frame=requestAnimationFrame(tick);
  return()=>cancelAnimationFrame(frame);
 },[value,award,identity]);
 return <strong className={award?'q-score-counting':''}>{shown}</strong>;
}
function outcomeFor(s,left){
 const player=s.players.find(p=>p.id===(s.active||s.last_active));
 const expired=s.phase==='answering'&&left===0;
 const locked=!s.active&&!!player&&['live','exhausted'].includes(s.phase)&&s.last_result==='wrong';
 const kind=s.phase==='correct'?'correct':s.phase==='revealed'||s.phase==='skipped'?'revealed':expired?'expired':s.phase==='answering'?'answering':locked?'locked':'waiting';
 return {player,kind};
}
function OutcomePanel({s,left}){
 const {player,kind}=outcomeFor(s,left);
 const label={waiting:s.phase==='ready'?'WAITING ROOM':s.phase==='exhausted'?'NO ELIGIBLE PLAYERS':'WAITING FOR BUZZ',answering:'FASTEST FINGER',correct:'CORRECT ANSWER',locked:'LOCKED OUT',expired:"TIME'S UP",revealed:s.phase==='skipped'?'QUESTION SKIPPED':'ANSWER REVEALED'}[kind];
 const subtitle={waiting:s.phase==='live'?'Buzzers are ready':'Countdown on standby',answering:'Answer now!',correct:'+'+s.points+' POINT'+(s.points===1?'':'S')+' AWARDED',locked:'Wrong answer · Awaiting next buzz',expired:'Awaiting the host decision',revealed:'NO POINTS AWARDED'}[kind];
 return <div className={'q-outcome-panel is-'+kind} data-feedback-origin>
  <div className="q-outcome-aura" aria-hidden="true"/>
  {kind==='correct'&&<div className="q-celebration" aria-hidden="true">{Array.from({length:12},(_,i)=><i key={i} style={{'--spark-angle':i*30+'deg','--spark-delay':(i%4)*.09+'s'}}/>)}</div>}
  <span className="eyebrow q-outcome-label">{label}</span>
  <div className="q-panel-player"><Avatar p={player} crowned={kind==='answering'||kind==='correct'} locked={kind==='locked'} large/><h2>{player?.name||'No active player'}</h2></div>
  <span className="q-outcome-subtitle">{subtitle}</span>
  <Timer s={s} left={left}/>
 </div>;
}
function EventFlights({s}){
 const [flight,setFlight]=useState(null);
 useEffect(()=>{
  const kind=s.phase==='answering'?'buzz':s.phase==='correct'?'points':null;
  const id=s.active||s.last_active;
  if(!kind||!id){setFlight(null);return}
  if(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)return;
  const player=s.players.find(p=>p.id===id);
  const roster=document.querySelector('[data-roster-player="'+id+'"]');
  const panel=document.querySelector('[data-feedback-origin] .q-avatar.large');
  const start=kind==='buzz'?roster:panel;
  const end=kind==='buzz'?panel:roster?.querySelector('.q-card-points');
  if(!start||!end||!player)return;
  const a=start.getBoundingClientRect(),b=end.getBoundingClientRect();
  const x=a.left+a.width/2,y=a.top+a.height/2;
  setFlight({kind,id,player,x,y,dx:b.left+b.width/2-x,dy:b.top+b.height/2-y,points:s.points});
  const timer=setTimeout(()=>setFlight(null),kind==='buzz'?850:1350);
  return()=>clearTimeout(timer);
 },[s.idx,s.phase,s.active,s.last_active,s.attempt]);
 if(!flight)return null;
 return <div aria-hidden="true" key={flight.kind+':'+s.idx+':'+s.attempt} className={'q-event-flight '+flight.kind} style={{left:flight.x,top:flight.y,'--flight-dx':flight.dx+'px','--flight-dy':flight.dy+'px'}}>
  {flight.kind==='buzz'?<div className="q-flight-player"><Avatar p={flight.player}/><b>{flight.player.name}</b></div>:<b>+{flight.points} PTS</b>}
 </div>;
}
function Roster({s,left}){
 const n=s.players.length,cols=n<=5?Math.max(1,n):Math.ceil(n/2);
 return n?<div className="q-roster" style={{'--cols':cols}}>{s.players.map(p=>{
  const isActive=s.active===p.id,locked=s.blocked.includes(p.id);
  const scored=isActive&&s.phase==='correct',expired=isActive&&activePhase(s)&&left===0;
  const effect=locked?'stolen':scored?'scored':expired?'expired':null;
  const revealed=!locked&&s.phase==='revealed'&&(s.active||s.last_active)===p.id;
  const status=locked?'Locked Out':scored?'Correct':expired?"Time's up":revealed?'Answer Revealed':isActive&&activePhase(s)?'Answering':null;
  const StatusIcon=locked?X:scored?Check:expired?TimerIcon:revealed?Eye:Zap;
  return <div key={p.id} data-roster-player={p.id} className={'q-player-card '+(isActive?'active ':'')+(locked?'locked ':'')+(expired?'expired ':'')+(scored?'scored ':'')+(revealed?'manual-reveal ':'')+(activePhase(s)&&!isActive&&!locked?'waiting':'')}>
   {effect&&<div aria-hidden="true" key={effect+':'+s.idx+(locked?'':':'+s.attempt)} className={'q-card-effect '+effect}/>} {locked&&<div aria-hidden="true" key={'wrong:'+s.idx} className="q-wrong-x"><X strokeWidth={4}/></div>}
   <div className="q-player-card-content"><Avatar p={p} crowned={isActive} locked={locked}/><div className="q-player-info">
    <b title={p.name}>{p.name}</b>
    <div className="q-player-meta"><span className="q-card-points"><Trophy aria-hidden="true" size={16}/><ScoreCount value={p.points} award={scored?s.points:0} identity={s.idx+':'+s.attempt}/> PTS</span></div>
   </div><div className="q-card-state">{status&&<><StatusIcon aria-hidden="true"/><span className="q-card-status">{status}</span>{scored&&<span className="q-card-award">+{s.points} PTS</span>}</>}</div></div>
  </div>
 })}</div>:<div className="empty-hint">Waiting for players to join…</div>
}
function Scoreboard({players,rankedPlayers=players}){const ranked=sortPlayers(players),allRanked=sortPlayers(rankedPlayers);return <section className="q-score"><h3><Trophy size={16}/> SCOREBOARD</h3>{ranked.map(p=><div className="q-score-row" key={p.id}><span className="rank">{rankOf(allRanked,p)}</span><Avatar p={p}/><span className="score-name" title={p.name}>{p.name}</span><b>{p.points} pts</b></div>)}{!players.length&&<p className="muted">No players yet.</p>}</section>}
function Timer({s,left}){return <div className={'q-timer '+(activePhase(s)?left<=5?'urgent':'running':s.phase==='correct'?'frozen':'')}><strong>{formatTime(left)}</strong><span>{s.phase==='correct'?'TIME FROZEN':activePhase(s)?left===0?"TIME'S UP":"ANSWERING TIME":s.phase==='revealed'?'ANSWER REVEALED':'STANDBY'}</span><div className="q-progress"><i style={{width:(left/s.seconds*100)+'%'}}/></div></div>}
function Stage({s,left}){return <div className={'q-stage '+(revealPhase(s)?'revealed':'')}>
 {s.phase==='ready'?<JoinQrCard mode="quiz" code={s.code} players={s.players.length} limit={10}/>:s.phase==='skipped'?<><SkipForward size={44}/><h1>Question skipped</h1><p>No points awarded.</p></>:<><div className="stage-label">{revealPhase(s)?'THE CORRECT ANSWER IS':s.points+' POINT'+(s.points===1?'':'S')}</div><Media q={s.question} answer={revealPhase(s)}/>{revealPhase(s)&&<div className="answer-result" role="status">{s.phase==='correct'?s.players.find(p=>p.id===s.active)?.name+' earns +'+s.points+' points!':'Answer revealed · No points awarded'}</div>}</>}
 </div>}
function Results({s,host}){const ranked=sortPlayers(s.players),top=ranked.filter(p=>rankOf(ranked,p)<=3),rest=ranked.filter(p=>rankOf(ranked,p)>3),win=top.filter(p=>rankOf(ranked,p)===1);return <div className="q-results"><div className="confetti" aria-hidden="true">{Array.from({length:50},(_,i)=><i key={i} style={{left:(i*137.3%100)+'%',background:['#f6b638','#42ef9a','#a3aefa','#fff'][i%4],animationDelay:(i%12*.15)+'s'}}/>)}</div><Trophy className="final-trophy" size={56}/><div className="eyebrow">GAME COMPLETE</div><h1>{win.length?'Congratulations, '+win.map(p=>p.name).join(' & ')+'!':'Game complete!'}</h1><div className={'podium '+(top.length>3?'ties':'')}>{top.map((p,i)=><div key={p.id} style={top.length===3&&win.length===1?{order:p.id===win[0].id?2:i===1?1:3}:undefined} className={'podium-place place-'+rankOf(ranked,p)}><Avatar p={p} large crowned={rankOf(ranked,p)===1}/><b>{p.name}</b><span>{p.points} pts</span><div className="podium-base">#{rankOf(ranked,p)}</div></div>)}</div>{rest.length>0&&<Scoreboard players={rest} rankedPlayers={ranked}/>} {host&&<button className="primary" onClick={home}>Back to home</button>}</div>}
function AudioControls({s,action,audio}){
 const [open,setOpen]=useState(false),[volume,setVolume]=useState(s.settings.volume);
 useEffect(()=>setVolume(s.settings.volume),[s.settings.volume]);
 return <div className="audio-controls"><button className="secondary small" onClick={async()=>{await audio.enable();setOpen(!open)}}>{s.settings.audio==='mute'?<VolumeX size={16}/>:<Volume2 size={16}/>} Audio</button>{open&&<div className="audio-menu"><h3>Sound effects</h3><label>PLAY ON<select value={s.settings.audio} onChange={e=>action('settings',{audio:e.target.value,volume})}><option value="tv">TV (host fallback)</option><option value="host">Host laptop</option><option value="both">Both displays</option><option value="mute">Mute</option></select></label><label>VOLUME {volume}%<input type="range" min="0" max="100" step="5" value={volume} onChange={e=>setVolume(+e.target.value)} onPointerUp={()=>action('settings',{audio:s.settings.audio,volume})} onKeyUp={()=>action('settings',{audio:s.settings.audio,volume})}/></label><div className="audio-tests">{['tick','timeout','correct','steal','reveal','buzz','finish'].map(n=><button key={n} className="secondary small" onClick={()=>audio.preview(n)}>{n}</button>)}</div><button className="secondary small full" onClick={()=>setOpen(false)}>Close</button></div>}</div>
}
function Host({s,left,action,busy,audio,botsEnabled,setBotsEnabled}){
 const [privateAnswer,setPrivateAnswer]=useState(false),[notice,setNotice]=useState('');
 const active=s.players.find(p=>p.id===s.active);
 useEffect(()=>setPrivateAnswer(false),[s.idx,s.phase]);
 async function invite(){try{await navigator.clipboard.writeText(playerJoinUrl('quiz',s.code));setNotice('Player link copied.')}catch{setNotice(playerJoinUrl('quiz',s.code))}}
 return <main className="q-shell host-shell"><Header><div className="header-actions"><span className="room-chip">ROOM <b>{s.code}</b> · {s.players.length}/10</span><JoinQrButton mode="quiz" code={s.code}/>{s.players.some(isVirtual)&&s.phase!=='finished'&&<button className="secondary small" aria-pressed={botsEnabled} onClick={()=>setBotsEnabled(v=>!v)}><Users size={16}/> {botsEnabled?'Pause bots':'Resume bots'}</button>}<button className="secondary small" onClick={invite}><Copy size={16}/> Invite players</button><button className="secondary small" onClick={()=>window.open(roleLink(s.code,'display',s.display_token),'_blank','noopener')}><Monitor size={16}/> Open TV display</button></div></Header>
 {notice&&<div className="q-notice" onClick={()=>setNotice('')}>{notice}</div>}
 {s.phase==='finished'?<Results s={s} host/>:<div className="host-grid"><section className="host-main"><div className="host-question-heading"><div><div className="eyebrow">{s.title}</div><h1>{s.idx<0?'Waiting room':'Question '+(s.idx+1)+' / '+s.total}</h1></div><Timer s={s} left={left}/></div><Stage s={s} left={left}/><Roster s={s} left={left}/><div className="q-host-bottom"><AudioControls s={s} action={action} audio={audio}/>{!audio.ready&&<button className="secondary small" onClick={audio.enable}><Volume2 size={15}/> Enable audio</button>}<div className="spacer"/>{s.phase==='ready'?<button className="primary" disabled={busy||!s.players.length} onClick={async()=>{await audio.enable();action('start')}}><Play size={16}/> Start game</button>:endPhase(s)?<button className="primary" disabled={busy} onClick={()=>action('next')}>{s.idx+1===s.total?'Finish game':'Next round'} <ArrowRight size={17}/></button>:<span className="round-status">{s.phase==='live'?'BUZZERS LIVE':s.phase==='exhausted'?'NO ELIGIBLE PLAYERS':left===0?"TIME'S UP — HOST DECIDES":'ANSWER IN PROGRESS'}</span>}</div></section>
 <aside className="host-side"><h3>HOST ACTIONS</h3><OutcomePanel s={s} left={left}/>
 <div className="q-field-row"><button className="correct-action" disabled={!activePhase(s)||busy} onClick={()=>action('correct')}><Check size={16}/> Correct</button><button className="danger" disabled={!activePhase(s)||busy} onClick={()=>action('steal')}><RefreshCw size={16}/> Steal</button></div>
 {['live','answering','exhausted'].includes(s.phase)&&<><button className="reveal-btn" disabled={busy} onClick={()=>confirm('Reveal the answer without awarding points?')&&action('reveal')}><Eye size={16}/> Reveal answer</button><div className="q-field-row"><button className="secondary small" onClick={()=>setPrivateAnswer(true)}><Lock size={14}/> Private answer</button><button className="secondary small" disabled={busy} onClick={()=>confirm('Skip this question without revealing the answer?')&&action('skip')}><SkipForward size={14}/> Skip</button></div></>}
 <Scoreboard players={s.players}/></aside><EventFlights s={s}/></div>}
 {privateAnswer&&<div className="crop-backdrop" onClick={()=>setPrivateAnswer(false)}><section className="q-preview-dialog" onClick={e=>e.stopPropagation()}><button className="secondary small" onClick={()=>setPrivateAnswer(false)}><X size={16}/> Close private answer</button><Media q={s.question} answer/></section></div>}
 </main>
}
function Audience({s,left,audio}){const active=s.players.find(p=>p.id===(s.active||s.last_active));return <main className="q-shell audience-shell"><Header><div className="header-actions">{!audio.ready&&<button className="secondary small" onClick={audio.enable}><Volume2 size={15}/> Enable sound</button>}<button className="secondary small" onClick={()=>{audio.enable();document.documentElement.requestFullscreen?.().catch(()=>{})}}><Maximize size={15}/> Full screen</button></div></Header>
 {s.phase==='finished'?<Results s={s}/>:<><div className="audience-heading"><span>{s.title}</span><span>ROOM {s.code} · {s.idx<0?'WAITING ROOM':`QUESTION ${s.idx+1} / ${s.total}`}</span></div><div className="audience-main"><Stage s={s} left={left}/><aside className="audience-timer"><OutcomePanel s={s} left={left}/></aside></div><Roster s={s} left={left}/><EventFlights s={s}/><div className={'audience-status '+(activePhase(s)&&left===0?'urgent':'')}>{s.phase==='ready'?'JOIN USING ROOM CODE '+s.code:s.phase==='live'?'BUZZERS ARE LIVE':s.phase==='answering'?left===0?"TIME'S UP — HOST'S DECISION":active?.name+' — ANSWER NOW!':s.phase==='exhausted'?'NO ELIGIBLE PLAYERS REMAIN':s.phase==='correct'?'CORRECT ANSWER!':s.phase==='revealed'?'ANSWER REVEALED':'QUESTION SKIPPED'}</div></>}
 </main>}
function Player({s,left,action,busy}){
 const me=s.players.find(p=>p.id===s.player_id), mine=s.active===s.player_id, locked=s.blocked.includes(s.player_id);
 const can=s.phase==='live'&&!locked,answering=activePhase(s)&&mine,correct=s.phase==='correct'&&mine;
 const status=correct?'CORRECT!':locked?'LOCKED OUT':answering?left===0?"TIME'S UP":"ANSWER NOW":activePhase(s)||s.phase==='correct'?'TOO LATE':can?'BUZZ!':'WAIT';
 return <main className="shell"><Header><span className="room-chip">{s.code}</span></Header><section className="player-screen q-player-screen"><Avatar p={me} large crowned={mine} locked={locked}/><h1>Good luck, <em>{me?.name}!</em></h1><span className="player-points">{me?.points||0} POINTS · {s.idx<0?'WAITING ROOM':`QUESTION ${s.idx+1}/${s.total}`}</span>
 {s.phase==='finished'?<><Trophy color="#f6b638" size={55}/><h2>Game complete!</h2><p>Your final score: {me?.points||0}</p><button className="secondary" onClick={home}>Home</button></>:<><div className="player-status">{s.phase==='ready'?'WAIT FOR THE HOST':locked?'WAIT FOR THE NEXT QUESTION':answering?left===0?'HOST WILL DECIDE':'YOU BUZZED FIRST!':s.phase==='exhausted'?'ALL ATTEMPTS USED':can?'BUZZERS ARE LIVE':endPhase(s)?'ROUND COMPLETE':s.players.find(p=>p.id===s.active)?.name+' buzzed first'}</div>
 <button className={'big-buzzer q-buzzer '+(can?'armed':correct||answering&&left>0?'winner-buzzer':locked||activePhase(s)||s.phase==='correct'?'late-buzzer':'')} disabled={!can||busy} onClick={()=>action('buzz')}><Zap size={52} fill="currentColor"/><strong>{status}</strong>{answering?<span className="phone-timer">{formatTime(left)}</span>:<small>{busy?'Sending…':can?'TAP AS FAST AS YOU CAN':locked?'ELIGIBLE NEXT ROUND':'WAIT FOR HOST'}</small>}</button>{activePhase(s)&&!mine&&<Timer s={s} left={left}/>}<div className="player-count"><Users/> {s.players.length}/10 players</div></>}
 </section></main>
}
function LiveRoom({db,session,warning}){
 const {state:s,error,busy,action,offset,connected,audioDisplay,trackAudio}=useRoom(db,session);
 const [now,setNow]=useState(Date.now());useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),100);return()=>clearInterval(timer)},[]);
 const [botsEnabled,setBotsEnabled]=useState(true),actionRef=useRef(action);actionRef.current=action;
 // Virtual players react at different speeds; only the host can send a
 // simulated buzz and the server verifies that it belongs to a fictional player.
 const eligibleBots=(s?.players||[]).filter(p=>isVirtual(p)&&!s.blocked.includes(p.id)).map(p=>p.id).join(',');
 useEffect(()=>{
  if(session.role!=='host'||!botsEnabled||s?.phase!=='live'||!eligibleBots)return;
  const ids=eligibleBots.split(',');
  const playerId=ids[Math.floor(Math.random()*ids.length)];
  const delay=1200+Math.random()*4300;
  const timer=setTimeout(()=>actionRef.current('simulate_buzz',{player_id:playerId,idx:s.idx,attempt:s.attempt}),delay);
  return()=>clearTimeout(timer);
 },[session.role,botsEnabled,s?.phase,s?.idx,s?.attempt,eligibleBots]);
 const left=s?activePhase(s)?Math.max(0,Math.min(s.seconds,Math.ceil((Date.parse(s.deadline)-(now+offset))/1000))):['correct','revealed','skipped'].includes(s.phase)&&Number.isFinite(s.stopped_seconds)?s.stopped_seconds:s.seconds:15;
 const audio=useSound(session.role,s,left,audioDisplay,trackAudio);
 if(!s)return <main className="shell"><Header/><section className="panel"><Back/><h1>{error?'Unable to connect':'Connecting…'}</h1><p>{error||'Loading room state'}</p>{error&&<button className="secondary" onClick={()=>{removeSession(session.role,session.code);home()}}>Return home</button>}</section></main>;
 return <>{(error||warning)&&<div className="q-global-error" role="alert">{error||warning}</div>}{!connected&&<div className="connection-indicator">Syncing via polling</div>}{session.role==='host'?<Host s={s} left={left} action={action} busy={busy} audio={audio} botsEnabled={botsEnabled} setBotsEnabled={setBotsEnabled}/>:session.role==='display'?<Audience s={s} left={left} audio={audio}/>:<Player s={s} left={left} action={action} busy={busy}/>}</>
}
export default function QuizApp({entry,db,CropDialog}){
 const [session,setSession]=useState(()=>{
  if(!initialCode)return null;
  const role=['host','display'].includes(initialView)?initialView:'player';
  const t=role==='display'?initialDisplayToken||readSession(role,initialCode):readSession(role,initialCode);
  if(t){if(role==='display')storeSession(role,initialCode,t);return {role,code:initialCode,token:t}}return null;
 });
 const [warning,setWarning]=useState('');
 function enter(role,code,token,w=''){storeSession(role,code,token);setSession({role,code,token});setWarning(w);history.replaceState(null,'',roleLink(code,role))}
 if(entry==='admin')return <Admin/>;
 if(session)return <LiveRoom db={db} session={session} warning={warning}/>;
 if(entry==='hostQuiz')return <HostSetup onSession={enter}/>;
 if(initialView==='display'||initialView==='host')return <main className="shell"><Header/><section className="panel"><Back/><h1>Session unavailable</h1><p>Use the original host browser or the audience link provided by the host.</p></section></main>;
 return <Join onSession={enter} CropDialog={CropDialog}/>;
}
