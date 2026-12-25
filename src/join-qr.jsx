import React,{useMemo,useRef,useState} from 'react';
import QRCode from 'qrcode';
import {QrCode,Copy,X} from 'lucide-react';
import './join-qr.css';

// Only the player URL is encoded. Never include the host or TV session token.
export function playerJoinUrl(mode,code,origin=window.location.origin,pathname=window.location.pathname){
 const url=new URL(pathname,origin);
 url.search='';url.hash='';
 url.searchParams.set(mode==='classic'?'room':'quiz',code);
 return url.toString();
}
function CodeImage({url}){
 const {path,side}=useMemo(()=>{
  const {modules}=QRCode.create(url,{errorCorrectionLevel:'M'});
  const n=modules.size,margin=4;const parts=[];
  for(let y=0;y<n;y++){for(let x=0;x<n;x++){if(modules.get(y,x))parts.push('M'+(x+margin)+' '+(y+margin)+'h1v1h-1z')}}
  return {path:parts.join(''),side:n+margin*2}
 },[url]);
 return <svg className="join-qr-image" viewBox={'0 0 '+side+' '+side} role="img" aria-label="Scan QR code to join the game" shapeRendering="crispEdges"><rect width={side} height={side} fill="#fff"/><path d={path} fill="#000"/></svg>
}
export function JoinQrCard({mode,code,players,limit}){
 const url=playerJoinUrl(mode,code);
 return <div className="join-qr-card"><CodeImage url={url}/><div className="join-qr-text"><h2>Scan to join</h2><p>Open your phone camera and scan the code.</p><div className="join-qr-room">ROOM <strong>{code}</strong></div>{typeof players==='number'&&<p>{players}{limit?'/'+limit:''} player{players===1&&!limit?'':'s'} joined</p>}</div></div>
}
export function JoinQrButton({mode,code}){
 const dialog=useRef(null);
 const [notice,setNotice]=useState('');
 const url=playerJoinUrl(mode,code);
 async function copy(){try{await navigator.clipboard.writeText(url);setNotice('Join link copied.')}catch{setNotice('Copy the link shown above.')}}
 return <><button className="secondary small" onClick={()=>{setNotice('');dialog.current?.showModal()}}><QrCode size={16}/> Join QR</button><dialog className="join-qr-dialog" ref={dialog} aria-label={'Join room '+code} onClick={e=>{if(e.target===e.currentTarget)dialog.current?.close()}}><div className="join-qr-dialog-body"><button className="secondary small join-qr-close" aria-label="Close join QR" onClick={()=>dialog.current?.close()} autoFocus><X size={17}/> Close</button><JoinQrCard mode={mode} code={code}/><div className="join-qr-url"><a href={url} target="_blank" rel="noopener noreferrer">{url}</a></div><button className="primary" onClick={copy}><Copy size={16}/> Copy join link</button>{notice&&<p role="status">{notice}</p>}</div></dialog></>
}
