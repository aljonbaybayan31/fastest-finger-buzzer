import {PGlite} from '@electric-sql/pglite';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
import {readQuizZip} from '../src/quiz-zip.js';
const {chromium}=createRequire(import.meta.url)('playwright');
const file=process.argv[2];
if(!file)throw Error('Pass a local ZIP of question/answer images.');
const {pairs}=await readQuizZip(new File([await readFile(file)],file));
const pair=pairs.find(v=>v.stem.toLowerCase()==='ln_3')||pairs[0];
const toUrl=async blob=>'data:'+blob.type+';base64,'+Buffer.from(await blob.arrayBuffer()).toString('base64');
const a=await toUrl(pair.a),b=await toUrl(pair.b);
const db=new PGlite();await db.exec("create role anon;create role authenticated;create role service_role;create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit int,allowed_mime_types text[]);create publication supabase_realtime;");
await db.exec(await readFile('supabase-v2.sql','utf8'));
const rpc=async(act,p={})=>(await db.query('select public.ffv2_call($1,$2::jsonb) data',[act,JSON.stringify(p)])).rows[0].data;
const admin=(await rpc('login',{valid:true})).token;
const q={question_type:'image',question_image:'questions/11111111-1111-1111-1111-111111111111.png',answer_type:'image',answer_image:'questions/22222222-2222-2222-2222-222222222222.png',seconds:5,points:1};
const quiz=await rpc('save_quiz',{token:admin,title:'Logo quality test',questions:[q]});
const room=await rpc('create',{quiz_id:quiz.id,sound:false});
for(let i=0;i<10;i++)await rpc('join',{code:room.code,name:'Player '+(i+1)});
const server=createServer(async(req,res)=>{
 try{
  if(req.url==='/api/quiz'){let data='';for await(const c of req)data+=c;const {action,...p}=JSON.parse(data);const r=await rpc(action,p);if(r.question?.question_image)r.question.question_url=a;if(r.question?.answer_image)r.question.answer_url=b;res.writeHead(r.error?400:200,{'Content-Type':'application/json'});res.end(JSON.stringify(r));return}
  const path=resolve('dist',req.url.split('?')[0].replace(/^\//,'')||'index.html');res.setHeader('Content-Type',path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':'text/html');res.end(await readFile(path))
 }catch(err){res.writeHead(400,{'Content-Type':'application/json'});res.end(JSON.stringify({error:err.message}))}
});
await new Promise(r=>server.listen(4183,'127.0.0.1',r));const base='http://127.0.0.1:4183/';
const browser=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),headless:true,args:['--no-sandbox']});
async function page(role,token,width,height){const c=await browser.newContext({viewport:{width,height}});await c.addInitScript(({role,token,code})=>localStorage.setItem('ffv2:'+role+':'+code,token),{role,token,code:room.code});const p=await c.newPage();await p.goto(base+'?quiz='+room.code+'&view='+role);return p}
async function verify(p,alt,shot){
 const image=p.getByAltText(alt,{exact:true});
 await image.waitFor();await p.waitForFunction(alt=>{const el=[...document.images].find(i=>i.alt===alt);return el?.dataset.enhanced==='true'&&el.complete&&el.naturalWidth>Number(el.dataset.originalWidth)},alt);
 const size=await image.evaluate(el=>({original:Number(el.dataset.originalWidth),width:el.naturalWidth,height:el.naturalHeight,rect:el.getBoundingClientRect().toJSON(),frame:el.parentElement.getBoundingClientRect().toJSON()}));
 assert(size.width>size.original);assert(size.rect.width<=size.frame.width+1&&size.rect.height<=size.frame.height+1);
 await p.screenshot({path:shot});return size;
}
try{
 const host=await page('host',room.token,1366,768),tv=await page('display',room.display_token,1920,1080);
 await host.getByRole('button',{name:'Start game'}).click();
 const hostSize=await verify(host,'Question image','/tmp/ff-logo-host.png'),tvSize=await verify(tv,'Question image','/tmp/ff-logo-tv.png');
 assert.equal(await tv.getByAltText('Answer image',{exact:true}).count(),0);
 host.once('dialog',d=>d.accept());await host.getByRole('button',{name:'Reveal answer',exact:true}).click();
 const answer=await verify(tv,'Answer image','/tmp/ff-logo-answer.png');
 console.log('PASS: actual logo image display enhancement and fit, matching reveal; original width '+hostSize.original+', enhanced width '+hostSize.width+', TV image frame '+Math.round(tvSize.frame.width)+'×'+Math.round(tvSize.frame.height)+', answer width '+answer.width+'.');
}finally{await browser.close();server.close();await db.close()}
