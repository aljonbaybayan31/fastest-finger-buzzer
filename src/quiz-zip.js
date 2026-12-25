// Standard ZIP import: pair <stem>_a and <stem>_b (case-insensitive).
// No archived paths are ever written, and extraction has bounded sizes.
const MB=1024*1024;
const types={png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp'};
const collator=new Intl.Collator('en',{numeric:true,sensitivity:'base'});
const crcTable=Uint32Array.from({length:256},(_,i)=>{let v=i;for(let j=0;j<8;j++)v=v&1?0xedb88320^(v>>>1):v>>>1;return v>>>0});
function crc32(buf){let c=0xffffffff;for(const b of buf)c=crcTable[(c^b)&255]^(c>>>8);return (c^0xffffffff)>>>0}
async function inflate(data,expected){
 const reader=new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
 let size=0;const parts=[];
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>expected)throw Error('Invalid ZIP entry size.');parts.push(value)}}
 finally{await reader.cancel().catch(()=>{})}
 if(size!==expected)throw Error('Invalid ZIP entry size.');
 const result=new Uint8Array(size);let offset=0;for(const part of parts){result.set(part,offset);offset+=part.length}return result
}
export async function readQuizZip(file){
 if(!file||file.size>30*MB)throw Error('Choose a ZIP file under 30 MB.');
 const bytes=new Uint8Array(await file.arrayBuffer()),v=new DataView(bytes.buffer),n=bytes.length;
 const u16=o=>v.getUint16(o,true),u32=o=>v.getUint32(o,true);
 let end=-1;for(let i=n-22;i>=Math.max(0,n-65557);i--)if(u32(i)===0x06054b50&&i+22+u16(i+20)===n){end=i;break}
 if(end<0)throw Error('Invalid ZIP file.');
 const count=u16(end+10),start=u32(end+16),length=u32(end+12);
 if(u16(end+4)||u16(end+6)||u16(end+8)!==count||count>1000||start+length>end)throw Error('Unsupported or oversized ZIP archive.');
 const decoder=new TextDecoder();const pairs=new Map();let pos=start,total=0;const folders=new Set();
 for(let i=0;i<count;i++){
  if(pos+46>start+length||u32(pos)!==0x02014b50)throw Error('Invalid ZIP directory.');
  const flags=u16(pos+8),method=u16(pos+10),crc=u32(pos+16),packed=u32(pos+20),size=u32(pos+24),nl=u16(pos+28),el=u16(pos+30),cl=u16(pos+32),off=u32(pos+42);
  const next=pos+46+nl+el+cl;if(next>start+length)throw Error('Invalid ZIP directory.');
  const path=decoder.decode(bytes.subarray(pos+46,pos+46+nl)).replace(/\\/g,'/');pos=next;
  if(path.startsWith('__MACOSX/')||path.split('/').some(part=>part.startsWith('.')))continue;
  const base=path.split('/').pop(),m=/^(.+)_([ab])\.(png|jpe?g|webp)$/i.exec(base);
  if(!m)continue;
  if((flags&1)||![0,8].includes(method)||size>2*MB||size===0||off+30>start||u32(off)!==0x04034b50||u16(off+8)!==method)throw Error('Unsupported or oversized image: '+base);
  const begin=off+30+u16(off+26)+u16(off+28);if(begin+packed>start)throw Error('Invalid ZIP entry: '+base);
  total+=size;if(total>50*MB)throw Error('ZIP images exceed 50 MB uncompressed.');
  const stem=m[1],side=m[2].toLowerCase(),key=stem.toLowerCase();let pair=pairs.get(key);
  if(!pair){pair={stem};pairs.set(key,pair)}
  if(pair[side])throw Error('Duplicate '+side.toUpperCase()+' image for '+stem+'.');
  pair[side]={base,type:types[m[3].toLowerCase()],method,crc,size,begin,packed};
  folders.add(path.split('/').length>1?path.split('/')[0]:'');
 }
 if(!pairs.size||pairs.size>100)throw Error('ZIP must contain 1–100 question/answer pairs named e.g. 1_a.png and 1_b.png.');
 const sorted=[...pairs.values()].sort((a,b)=>collator.compare(a.stem,b.stem));
 const missing=sorted.filter(p=>!p.a||!p.b).map(p=>p.stem);
 if(missing.length)throw Error('Missing question or answer image: '+missing.join(', '));
 async function extract(entry){
  const raw=bytes.subarray(entry.begin,entry.begin+entry.packed);
  const buffer=entry.method===0?raw:await inflate(raw,entry.size);
  if(buffer.length!==entry.size||crc32(buffer)!==entry.crc)throw Error('Corrupted image: '+entry.base);
  // Match the actual supported file signatures before uploading.
  const valid=entry.type==='image/png'?buffer.length>=8&&[137,80,78,71,13,10,26,10].every((b,i)=>buffer[i]===b):
   entry.type==='image/jpeg'?buffer[0]===255&&buffer[1]===216&&buffer[2]===255:
   buffer.length>=12&&String.fromCharCode(...buffer.subarray(0,4))==='RIFF'&&String.fromCharCode(...buffer.subarray(8,12))==='WEBP';
  if(!valid)throw Error('Invalid image: '+entry.base);
  return new Blob([buffer],{type:entry.type});
 }
 const output=[];for(const pair of sorted)output.push({stem:pair.stem,a:await extract(pair.a),b:await extract(pair.b)});
 const folder=folders.size===1?[...folders][0]:'';
 const title=(folder||file.name.replace(/\.zip$/i,'')).trim().slice(0,100)||'Imported image quiz';
 return {title,pairs:output}
}
