import {createClient} from '@supabase/supabase-js';
import {randomUUID, timingSafeEqual, createHash} from 'node:crypto';

const allowed=new Set(['catalog','lookup','create','join','state','buzz','simulate_buzz','start','next','correct','steal','reveal','skip','settings','library','save_quiz','delete_quiz','logout']);
const bucket='ffv2-media';
const signed=new Map();
function samePin(a,b){
 const hash=x=>createHash('sha256').update(String(x)).digest();
 return timingSafeEqual(hash(a),hash(b));
}
async function rpc(db,act,p={}){
 const {data,error}=await db.rpc('ffv2_call',{act,p});
 if(error) throw new Error(error.code==='PGRST202'?'V2 database migration has not been installed yet.':error.message);
 if(data?.error) throw new Error(data.error);
 return data;
}
async function sign(db,path){
 if(!path)return null;
 if(!/^(questions|players\/[0-9a-f-]{36})\/[0-9a-f-]{36}\.(jpg|png|webp)$/.test(path)) return null;
 const cached=signed.get(path);
 if(cached&&cached.until>Date.now())return cached.url;
 const {data,error}=await db.storage.from(bucket).createSignedUrl(path,3600);
 if(error)return null;
 if(signed.size>1000)signed.clear();
 signed.set(path,{url:data.signedUrl,until:Date.now()+3000000});
 return data.signedUrl;
}
async function enrichQuestion(db,q){
 if(!q)return q;
 const [question_url,answer_url]=await Promise.all([sign(db,q.question_image),sign(db,q.answer_image)]);
 return {...q,question_url,answer_url};
}
// Only these fictional built-in profile photos bypass private storage signing.
async function playerPhoto(db,path){
 if(typeof path==='string'&&/^simulated-avatars\/(miguel|sofia|jasmine|paolo|bianca|gabriel|kyla)\.jpg$/.test(path))return '/'+path;
 return sign(db,path);
}
async function enrich(db,data){
 if(data.question)data.question=await enrichQuestion(db,data.question);
 if(data.players)data.players=await Promise.all(data.players.map(async p=>({...p,photo_url:await playerPhoto(db,p.photo)})));
 if(data.quizzes?.some(q=>q.questions))data.quizzes=await Promise.all(data.quizzes.map(async q=>({...q,questions:await Promise.all(q.questions.map(v=>enrichQuestion(db,v)))})));
 return data;
}
function validImage(data){
 const m=/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(data||'');
 if(!m||m[2].length>2800000)throw new Error('Use a JPEG, PNG or WebP image under 2 MB.');
 const bytes=Buffer.from(m[2],'base64');
 const type=m[1];
 const magic=type==='jpeg'?bytes[0]===255&&bytes[1]===216&&bytes[2]===255:type==='png'?bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP';
 if(!magic||!bytes.length||bytes.length>2097152)throw new Error('Invalid image or image too large.');
 return {bytes,type,ext:type==='jpeg'?'jpg':type};
}
function cleanQuestion(q){
 const {question_type,question_text,question_image,answer_type,answer_text,answer_image,seconds,points}=q;
 return {question_type,question_text:question_type==='image'?'':String(question_text||''),question_image:question_type==='text'?null:question_image||null,
 answer_type,answer_text:answer_type==='image'?'':String(answer_text||''),answer_image:answer_type==='text'?null:answer_image||null,seconds:Number(seconds),points:Number(points)};
}
export default async function handler(req,res){
 res.setHeader('Cache-Control','no-store');
 if(req.method!=='POST')return res.status(405).json({error:'POST required'});
 const url=process.env.VITE_SUPABASE_URL, key=process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!url||!key)return res.status(503).json({error:'V2 server setup is incomplete. Configure SUPABASE_SERVICE_ROLE_KEY in Vercel.'});
 try{
  const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
  const body=typeof req.body==='string'?JSON.parse(req.body):req.body;
  const {action,...p}=body||{};
  if(action==='login'){
   const pin=process.env.FF_ADMIN_PIN;
   if(!pin||!/^[0-9]{6,12}$/.test(pin))throw new Error('Set a 6–12 digit FF_ADMIN_PIN in Vercel before enabling editing.');
   return res.status(200).json(await rpc(db,'login',{valid:samePin(String(p.pin||''),pin)}));
  }
  if(action==='upload_question'||action==='upload_photo'){
   const auth=await rpc(db,action==='upload_question'?'admin_check':'photo_check',{token:p.token,code:p.code});
   const {bytes,type,ext}=validImage(p.image);
   const path=(action==='upload_question'?'questions/':'players/'+auth.id+'/')+randomUUID()+'.'+ext;
   const {error}=await db.storage.from(bucket).upload(path,bytes,{contentType:'image/'+type,upsert:false});
   if(error)throw new Error(error.message);
   if(action==='upload_photo')return res.status(200).json(await enrich(db,await rpc(db,'photo',{token:p.token,code:p.code,path})));
   return res.status(200).json({path,url:await sign(db,path)});
  }
  if(!allowed.has(action))return res.status(400).json({error:'Unknown action'});
  if(action==='save_quiz'){
   if(!Array.isArray(p.questions))throw new Error('Invalid questions');
   p.questions=p.questions.map(cleanQuestion);
  }
  return res.status(200).json(await enrich(db,await rpc(db,action,p)));
 }catch(err){return res.status(400).json({error:String(err.message||'Request failed')});}
}
