import {PGlite} from '@electric-sql/pglite';
import {createRequire} from 'node:module';import {createServer} from 'node:http';import {readFile} from 'node:fs/promises';import {resolve} from 'node:path';import assert from 'node:assert/strict';
const require=createRequire(import.meta.url); const {chromium}=require('playwright');
const db=new PGlite();await db.exec("create role anon;create role authenticated;create role service_role;create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit int,allowed_mime_types text[]);create publication supabase_realtime;");
await db.exec(await readFile('supabase-v2.sql','utf8'));
const rpc=async(act,p={})=>(await db.query('select public.ffv2_call($1,$2::jsonb) data',[act,JSON.stringify(p)])).rows[0].data;
const admin=(await rpc('login',{valid:true})).token;
const q={question_type:'text',question_text:'Ano ang pambansang bulaklak ng Pilipinas?',answer_type:'text',answer_text:'Sampaguita',points:2,seconds:3};
const quiz=await rpc('save_quiz',{token:admin,title:'Pinoy Trivia',questions:[q,{...q,question_text:'Ano ang pinakamalaking planeta?',answer_text:'Jupiter',seconds:10,question_type:'both',answer_type:'both',question_image:'questions/11111111-1111-1111-1111-111111111111.jpg',answer_image:'questions/22222222-2222-2222-2222-222222222222.jpg'}]});
const room=await rpc('create',{quiz_id:quiz.id,order:'ordered',sound:false});
const names=['Aljon','Kev','Miguel','Sofia','Jasmine','Paolo','Bianca','Gabriel','Kyla','Very Long Player Name'];
const players=[];for(const name of names)players.push(await rpc('join',{code:room.code,name}));
for(const name of names.slice(2,9))await db.query('update ffv2.players set photo=$1 where room_code=$2 and name=$3',['simulated-avatars/'+name.toLowerCase()+'.jpg',room.code,name]);
const server=createServer(async(req,res)=>{
 try{
  if(req.url==='/api/quiz'){let buf='';for await(const chunk of req)buf+=chunk;const {action,...p}=JSON.parse(buf);const data=await rpc(action==='login'?'login':action,action==='login'?{valid:p.pin==='123456'}:p);if(data.players)for(const p of data.players)if(p.photo?.startsWith('simulated-avatars/'))p.photo_url='/'+p.photo;if(data.question){const img='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==';if(data.question.question_image)data.question.question_url=img;if(data.question.answer_image)data.question.answer_url=img;}res.writeHead(data.error?400:200,{'Content-Type':'application/json'});res.end(JSON.stringify(data));return}
  const path=resolve('dist',req.url.split('?')[0].replace(/^\//,'')||'index.html');
  const file=await readFile(path);
  res.setHeader('Content-Type',path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':path.endsWith('.jpg')?'image/jpeg':'text/html');res.end(file);
 }catch(e){res.writeHead(req.url==='/api/quiz'?400:404,{'Content-Type':'application/json'});res.end(JSON.stringify({error:e.message}))}
});
await new Promise(r=>server.listen(4179,'127.0.0.1',r));const base='http://127.0.0.1:4179/';
const browser=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),headless:true,args:['--no-sandbox']});
const errors=[];async function page(role,token,viewport){const c=await browser.newContext({viewport});await c.addInitScript(({role,token,code})=>localStorage.setItem('ffv2:'+role+':'+code,token),{role,token,code:room.code});const p=await c.newPage();p.on('pageerror',e=>errors.push(e.message));await p.goto(base+'?quiz='+room.code+'&view='+role);return p}
try{
 const host=await page('host',room.token,{width:1366,height:768});
 const display=await page('display',room.display_token,{width:1920,height:1080});
 const phone=await page('player',players[1].token,{width:390,height:844});
 await host.getByRole('button',{name:'Pause bots'}).click();
 await host.getByRole('button',{name:'Start game'}).click();
 await phone.getByRole('button',{name:/BUZZ!/}).click();
 await host.getByRole('button',{name:'Correct',exact:true}).waitFor();
 await host.waitForFunction(()=>document.querySelector('.active-player h2')?.textContent==='Kev');
 await display.getByText(/ANSWER NOW!/).waitFor();
 assert.equal(await host.locator('.q-player-card').count(),10);assert.equal(await display.locator('.q-player-card').count(),10);
 for(const page of [host,display]){
  await page.waitForFunction(()=>Array.from(document.querySelectorAll('.q-player-card img')).length===7 && Array.from(document.querySelectorAll('.q-player-card img')).every(img=>img.complete&&img.naturalWidth>0));
  assert.equal(await page.locator('.q-player-card').evaluateAll(cards=>cards.every(c=>{const box=c.getBoundingClientRect();return Array.from(c.querySelectorAll('.q-avatar,.q-player-info,.q-card-points,.q-card-status')).every(el=>{const r=el.getBoundingClientRect();return r.left>=box.left-1&&r.right<=box.right+1&&r.top>=box.top-1&&r.bottom<=box.bottom+1})})),true,'card content inside card');
 }
 assert.equal(await host.locator('.q-player-card.active .q-card-status').textContent(),'Answering');
 await host.screenshot({path:'/tmp/ff-host.png',fullPage:true});await display.screenshot({path:'/tmp/ff-tv.png',fullPage:true});await phone.screenshot({path:'/tmp/ff-player.png',fullPage:true});
 await host.getByText("TIME'S UP",{exact:true}).first().waitFor();
 assert.equal(await host.getByRole('button',{name:'Correct',exact:true}).isEnabled(),true);
 await host.locator('.q-player-card.expired .q-card-effect.expired').waitFor();
 assert.equal(await host.locator('.q-player-card.expired .q-card-status').textContent(),"Time's up");
 await display.locator('.q-player-card.expired .q-card-effect.expired').waitFor();
 await host.getByRole('button',{name:'Correct',exact:true}).click();
 await display.getByText('Sampaguita',{exact:true}).waitFor();
 await host.locator('.q-player-card.scored .q-card-effect.scored').waitFor();
 await display.locator('.q-player-card.scored .q-card-effect.scored').waitFor();
 assert.equal(await host.locator('.q-player-card.scored .q-card-points').innerText(),'2 PTS');
 await phone.getByRole('button',{name:/CORRECT!/}).waitFor();
 assert.equal(await phone.getByText('Sampaguita',{exact:true}).count(),0);
 await host.getByRole('button',{name:'Next round'}).click();await display.getByAltText('Question image').waitFor();
 await phone.getByRole('button',{name:/BUZZ!/}).click();
 await host.getByRole('button',{name:'Steal',exact:true}).click();
 await phone.getByRole('button',{name:/LOCKED OUT/}).waitFor();
 await host.locator('.q-player-card.locked .q-card-effect.stolen').waitFor();
 await display.locator('.q-player-card.locked .q-card-effect.stolen').waitFor();
 await host.getByRole('button',{name:'Resume bots'}).click();
 await host.waitForFunction(()=>{const el=document.querySelector('.q-player-card.active img');return el&&el.getAttribute('src')?.startsWith('/simulated-avatars/')},{timeout:10000});
 assert.equal(await host.getByRole('button',{name:'Correct',exact:true}).isEnabled(),true);
 host.once('dialog',d=>d.accept());await host.getByRole('button',{name:'Reveal answer',exact:true}).click();await display.getByText('Jupiter',{exact:true}).waitFor();await display.getByAltText('Answer image').waitFor();await host.getByRole('button',{name:'Finish game'}).click();await display.getByText('GAME COMPLETE',{exact:true}).waitFor();console.log('PASS: 10-player host, TV and phone browser flow, expiry, correct, next, steal, reveal, final results');
 }catch(e){console.error(e);process.exitCode=1}
 finally{console.log('Browser page errors:',errors);if(errors.length)process.exitCode=1;await browser.close();server.close();await db.close()}
