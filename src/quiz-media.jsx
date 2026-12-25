import React,{useEffect,useState} from 'react';

// Display-only enhancement. The original uploads and quiz records are never altered.
// Use a bounded resampling canvas and a mild unsharp pass for small raster images.
async function sharpenForDisplay(src){
 const source=new window.Image();source.crossOrigin='anonymous';source.src=src;await source.decode();
 const w=source.naturalWidth,h=source.naturalHeight,longest=Math.max(w,h);
 if(!w||!h||longest>640)return null;
 const scale=Math.min(longest<=320?3:2,1280/longest);
 const canvas=document.createElement('canvas');
 canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale);
 const ctx=canvas.getContext('2d',{willReadFrequently:true});if(!ctx)return null;
 ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
 ctx.drawImage(source,0,0,canvas.width,canvas.height);
 const pixels=ctx.getImageData(0,0,canvas.width,canvas.height);
 const input=new Uint8ClampedArray(pixels.data),out=pixels.data,step=scale>=2.5?2:1,stride=canvas.width*4;
 const amount=longest<=320?.65:.35;
 for(let y=step;y<canvas.height-step;y++)for(let x=step;x<canvas.width-step;x++){
  const i=y*stride+x*4,left=i-step*4,right=i+step*4,up=i-step*stride,down=i+step*stride;
  // Avoid dark fringes around translucent artwork.
  if(input[i+3]<250||input[left+3]<250||input[right+3]<250||input[up+3]<250||input[down+3]<250)continue;
  for(let c=0;c<3;c++){
   const center=input[i+c],average=(input[left+c]+input[right+c]+input[up+c]+input[down+c])/4;
   out[i+c]=center+amount*(center-average);
  }
 }
 ctx.putImageData(pixels,0,0);
 return new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
}

export function QuizMediaImage({url,alt}){
 const [dimensions,setDimensions]=useState(null),[enhanced,setEnhanced]=useState(null);
 const original=dimensions?.url===url?dimensions:null;
 const display=enhanced?.url===url?enhanced.src:url;
 useEffect(()=>{
  if(!original||Math.max(original.width,original.height)>640)return;
  let cancelled=false,objectUrl='';
  sharpenForDisplay(url).then(blob=>{
   if(!blob||cancelled)return;
   objectUrl=URL.createObjectURL(blob);
   setEnhanced({url,src:objectUrl});
  }).catch(()=>{/* Original URL remains visible when cross-origin canvas access is unavailable. */});
  return()=>{cancelled=true;if(objectUrl)URL.revokeObjectURL(objectUrl)};
 },[url,original?.width,original?.height]);
 // Bound enlargement of tiny source images, while retaining the aspect ratio.
 // Larger originals use the entire available media frame.
 const style=original&&Math.max(original.width,original.height)<=640?{
  maxWidth:'min(100%, '+Math.round(original.width*3.5)+'px)',
  maxHeight:'min(100%, '+Math.round(original.height*3.5)+'px)'
 }:undefined;
 return <div className="quiz-image-frame"><img key={url} src={display} alt={alt} draggable={false} style={style}
  data-original-width={original?.width} data-enhanced={enhanced?.url===url?'true':'false'}
  onLoad={e=>{if(display===url){const {naturalWidth:width,naturalHeight:height}=e.currentTarget;if(width&&height)setDimensions({url,width,height})}}}
  onError={()=>{if(display!==url)setEnhanced(null)}}/></div>
}
