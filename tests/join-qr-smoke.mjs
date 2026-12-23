import {PGlite} from '@electric-sql/pglite';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
import jsQR from 'jsqr';
import {PNG} from 'pngjs';
const {chromium}=createRequire(import.meta.url)('playwright');
const db=new PGlite();
await db.exec("create role anon; create role authenticated; create role service_role; create schema storage; create table storage.buckets(id text primary key,name text,public boolean,file_size_limit int,allowed_mime_types text[]); create publication supabase_realtime;");
await db.exec(await readFile('supabase-v2.sql','utf8'));
const rpc=async(act,p={})=>(await db.query('select public.ffv2_call($1,$2::jsonb) data',[act,JSON.stringify(p)])).rows[0].data;
const admin=(await rpc('login',{valid:true})).token;
const quiz=await rpc('save_quiz',{token:admin,title:'QR test',questions:[{question_type:'text',question_text:'Question',answer_type:'text',answer_text:'Answer',seconds:5,points:1}]});
const room=await rpc('create',{quiz_id:quiz.id,sound:false});
await rpc('join',{code:room.code,name:'Tester'});
const server=createServer(async(req,res)=>{
 try{
 if(req.url==='/api/quiz'){
  let b='';for await(const chunk of req)b+=chunk;const {action,...p}=JSON.parse(b);const out=await rpc(action,p);res.writeHead(out.error?400:200,{'content-type':'application/json'});res.end(JSON.stringify(out));return
 }
 const file=resolve('dist',req.url.split('?')[0].replace(/^\//,'')||'index.html');res.setHeader('content-type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html');res.end(await readFile(file))
 }catch(e){res.writeHead(400,{'content-type':'application/json'});res.end(JSON.stringify({error:e.message}))}
});
await new Promise(r=>server.listen(4181,'127.0.0.1',r));
const base='http://127.0.0.1:4181/';
const browser=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),headless:true,args:['--no-sandbox']});
const contexts=[];
async function page(width,height,init){
 const context=await browser.newContext({viewport:{width,height}});contexts.push(context);
 if(init)await context.addInitScript(({role,code,token})=>localStorage.setItem('ffv2:'+role+':'+code,token),init);
 return context.newPage();
}
async function decode(locator,want){
 await locator.waitFor({state:'visible'});
 const png=PNG.sync.read(await locator.screenshot());const decoded=jsQR(new Uint8ClampedArray(png.data),png.width,png.height);
 assert.equal(decoded?.data,want,'Rendered QR should decode to the exact player link');
}
try{
 const host=await page(1366,768,{role:'host',code:room.code,token:room.token});
 await host.goto(base+'?quiz='+room.code+'&view=host');const quizUrl=base+'?quiz='+room.code;
 await decode(host.locator('.q-stage .join-qr-image'),quizUrl);
 const display=await page(1920,1080,{role:'display',code:room.code,token:room.display_token});
 await display.goto(base+'?quiz='+room.code+'&view=display');await decode(display.locator('.q-stage .join-qr-image'),quizUrl);
 await display.screenshot({path:'/tmp/ff-tv-qr.png'});
 await host.screenshot({path:'/tmp/ff-host-qr.png'});
 await host.getByRole('button',{name:'Start game'}).click();await host.getByText('Question',{exact:true}).waitFor();
 await host.getByRole('button',{name:'Join QR'}).click();await decode(host.getByRole('dialog').locator('.join-qr-image'),quizUrl);
 await host.keyboard.press('Escape');assert.equal(await host.getByRole('dialog').count(),0);
 await display.locator('.q-stage .join-qr-image').waitFor({state:'hidden'});
 const phone=await page(390,844);await phone.goto(quizUrl);assert.equal(await phone.getByLabel('ROOM CODE').inputValue(),room.code);
 const classic=await page(1366,768);
 let classicRoom;
 await classic.route('https://example.supabase.co/rest/v1/**',async route=>{
  const req=route.request();let data=[];
  if(req.url().includes('ff_rooms')){
   if(req.method()==='POST')classicRoom={...req.postDataJSON(),winner_id:null,winner_name:null};
   data=classicRoom||{};
  }
  await route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(data)})
 });
 await classic.goto(base);await classic.getByRole('button',{name:'Host a game'}).click();await classic.getByRole('button',{name:'Classic buzzer'}).click();await classic.getByRole('button',{name:'Host a game'}).click();
 await classic.locator('.classic-join-qr').waitFor();const classicUrl=base+'?room='+classicRoom.code;
 await decode(classic.locator('.classic-join-qr .join-qr-image'),classicUrl);
 await classic.getByRole('button',{name:'Join QR'}).click();await decode(classic.getByRole('dialog').locator('.join-qr-image'),classicUrl);
 await classic.keyboard.press('Escape');await classic.screenshot({path:'/tmp/ff-classic-qr.png'});
 const classicPhone=await page(390,844);await classicPhone.goto(classicUrl);await classicPhone.waitForFunction(code=>document.querySelector('input[placeholder="ABCDE"]')?.value===code,classicRoom.code);
 console.log('PASS: QR images decoded for Classic host, Quiz host, Quiz TV and both host dialogs; both join-page room codes prefilled, and TV QR removed when game starts.');
}finally{await browser.close();server.close();await db.close()}
