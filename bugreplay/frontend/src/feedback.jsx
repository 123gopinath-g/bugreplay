import React,{useState} from 'react';
import {Capacitor} from '@capacitor/core';
import {Haptics} from '@capacitor/haptics';
import {Vibrate,Volume2} from 'lucide-react';

const native=Capacitor.isNativePlatform();
const supports=native || typeof navigator.vibrate==='function';
const enabled=k=>localStorage.getItem('br-feedback-'+k)!=='off';
const sounds=['tap','select'].map(name=>{
 const audio=new Audio('/'+name+'.wav');
 audio.preload='auto';
 return audio;
});
let last=-100;
function feedback(strong=false,only=''){
 const now=performance.now();
 if(!only && now-last<40) return;
 last=now;
 if(only!=='sound' && supports && enabled('haptic')){
   const duration=strong?22:10;
   if(native) Haptics.vibrate({duration}).catch(()=>{});
   else try{navigator.vibrate(duration);}catch{}
 }
 if(only!=='haptic' && enabled('sound')){
   const audio=sounds[Number(strong)];
   try{audio.currentTime=0;audio.play().catch(()=>{});}catch{}
 }
}
export function listen(){
 const tap=e=>{
  if(!native && e.pointerType!=='touch' && !window.matchMedia('(pointer:coarse)').matches) return;
  const button=e.target.closest('button');
  if(!button || button.disabled || button.closest('[data-feedback]') || button.getAttribute('aria-disabled')==='true')return;
  feedback(button.matches('.btn-primary,.dataRow,.nav-item,.mobileBar button'));
 };
 document.addEventListener('click',tap,true);
 return ()=>document.removeEventListener('click',tap,true);
}
export function TouchControls(){
 const [,rerender]=useState(0);
 function change(k){
  const active=!enabled(k);
  localStorage.setItem('br-feedback-'+k,active?'on':'off');
  rerender(x=>x+1);
  if(active) feedback(true,k);
  if(!active&&k==='sound') sounds.forEach(s=>s.pause());
 }
 return <section className="touchPanel" data-feedback="">
  <div className="between"><h2>Touch feedback</h2><button className="testTap" onClick={()=>feedback(true,'both')}>Test tap</button></div>
  {[[Vibrate,'haptic','Vibration'],[Volume2,'sound','Touch sounds']].map(([Icon,key,label])=>
   <button key={key} className="touchRow" role="switch" aria-label={label} aria-checked={(key==='sound'||supports)&&enabled(key)}
      disabled={key==='haptic'&&!supports} onClick={()=>change(key)}>
    <Icon size={18}/>{label}{key==='haptic'&&!supports?<small>Unavailable</small>:<i/>}
   </button>)}
 </section>
}
