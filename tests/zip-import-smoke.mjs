import {PGlite} from '@electric-sql/pglite';
import {createRequire} from 'node:module';const {chromium}=createRequire(import.meta.url)('playwright');
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import {readQuizZip} from '../src/quiz-zip.js';
const zip=process.argv[2];
if(!zip)throw Error('Pass a local ZIP of paired images as the first argument.');
const expected=await readQuizZip(new File([await readFile(zip)],zip.split('/').pop()));
const db=new PGlite();await db.exec("create role anon;create role authenticated;create role service_role;create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit int,allowed_mime_types text[]);create publication supabase_realtime;");
await db.exec(await readFile('supabase-v2.sql','utf8'));
const rpc=async(act,p={})=>(await db.query('select public.ffv2_call($1,$2::jsonb) data',[act,JSON.stringify(p)])).rows[0].data;
const files=new Map();
const server=createServer(async(req,res)=>{
 try{
  if(req.url==='/api/quiz'){
   let buf='';for await(const c of req)buf+=c;
   const {action,...p}=JSON.parse(buf);let data;
   if(action==='upload_question'){
    const auth=await rpc('admin_check',{token:p.token});assert.equal(auth.ok,true);
    assert.match(p.image,/^data:image\/(png|jpeg|webp);base64,/);
    const ext=p.image.match(/^data:image\/(png|jpeg|webp);/)[1];
    const path='questions/'+randomUUID()+'.'+(ext==='jpeg'?'jpg':ext);
    files.set(path,p.image);data={path,url:p.image};
   }else data=await rpc(action,action==='login'?{valid:p.pin==='123456'}:p);
   if(action==='library')for(const q of data.quizzes||[])for(const v of q.questions){v.question_url=files.get(v.question_image);v.answer_url=files.get(v.answer_image)}
   res.writeHead(data.error?400:200,{'Content-Type':'application/json'});res.end(JSON.stringify(data));return;
  }
  const path=resolve('dist',req.url.split('?')[0].replace(/^\//,'')||'index.html');
  res.setHeader('Content-Type',path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':'text/html');res.end(await readFile(path));
 }catch(err){res.writeHead(400,{'Content-Type':'application/json'});res.end(JSON.stringify({error:err.message}))}
});
await new Promise(r=>server.listen(4178,'127.0.0.1',r));
const browser=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),headless:true,args:['--no-sandbox']});
try{
 const p=await browser.newPage();p.on('dialog',d=>d.accept());
 await p.goto('http://127.0.0.1:4178/');await p.getByRole('button',{name:'Manage questionnaires'}).click();
 await p.getByLabel('ADMIN PIN').fill('123456');await p.getByRole('button',{name:'Unlock'}).click();
 await p.getByText('Questionnaire library').waitFor();
 assert.equal(await p.getByLabel('IMPORT TIMER (SECONDS)').inputValue(),'5');
 await p.locator('input[type=file]').setInputFiles(zip);
 await p.getByText('Imported "'+expected.title+'" — '+expected.pairs.length+' questions, 5 seconds each.').waitFor({timeout:60000});
 const result=await db.query('select title,questions from ffv2.quizzes');assert.equal(result.rows.length,1);
 const {title,questions}=result.rows[0];assert.equal(title,expected.title);assert.equal(questions.length,expected.pairs.length);
 for(let i=0;i<questions.length;i++){
  const q=questions[i],pair=expected.pairs[i];
  assert(q.seconds===5&&q.points===1&&q.question_type==='image'&&q.answer_type==='image');
  for(const [key,side] of [['question_image','a'],['answer_image','b']]){
   const actual=Buffer.from(files.get(q[key]).split(',')[1],'base64');const want=Buffer.from(await pair[side].arrayBuffer());assert.deepEqual(actual,want);
  }
 }
 await p.reload();await p.getByRole('button',{name:'Manage questionnaires'}).click();await p.getByText(expected.pairs.length+' questions',{exact:true}).waitFor();
 console.log('PASS: imported '+questions.length+' exact image pairs from ZIP in browser, 5 seconds, 1 point, persisted and refreshed.');
 const game=await rpc('create',{quiz_id:(await rpc('catalog')).quizzes[0].id,order:'ordered',sound:false});
 const player=await rpc('join',{code:game.code,name:'Tester'});const host={code:game.code,token:game.token};const before=await rpc('state',host);const started=await rpc('start',{...host,revision:before.revision});
 assert.equal(started.seconds,5);assert.equal(started.deadline,null);
 const buzz=await rpc('buzz',{code:game.code,token:player.token,idx:started.idx,attempt:started.attempt});
 assert(buzz.deadline);const left=Date.parse(buzz.deadline)-Date.parse(buzz.server_now);assert(left>4500&&left<=5000);
 console.log('PASS: host game starts with five-second configured duration.');
}finally{await browser.close();server.close();await db.close()}
