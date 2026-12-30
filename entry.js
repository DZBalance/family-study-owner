(async()=>{
  const $=id=>document.getElementById(id),info=$('intro'),message=$('message'),waitBox=$('waitBox');
  const fail=text=>{info.textContent=text;waitBox.hidden=true;$('needToken').hidden=false};
  if(window.top!==window.self){fail('请在系统浏览器中打开。');return}
  if('serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).catch(()=>{});
  if(!crypto.subtle||!window.indexedDB){fail('请用新版手机或电脑浏览器，在普通窗口中打开。');return}
  const subtle=crypto.subtle,root=new URL('./',location.href);
  const rawHash=location.hash;
  let incoming=null,badLink=false;
  if(rawHash.startsWith('#owner=')){
    const match=rawHash.match(/^#owner=([A-Za-z0-9_-]{43})$/);
    if(match)incoming=match[1];else badLink=true;
    history.replaceState(null,'',location.pathname+location.search);
  }
  let bytes=null;
  if(incoming){
    try{
      const b=Uint8Array.from(atob(incoming.replace(/-/g,'+').replace(/_/g,'/')+'='),c=>c.charCodeAt(0));
      if(b.length===32)bytes=b;else badLink=true;
    }catch{badLink=true}
  }
  const db=await new Promise(resolve=>{
    const req=indexedDB.open('family-study-owner:vault',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('access');
    req.onsuccess=()=>resolve(req.result);req.onerror=()=>resolve(null);
  });
  if(!db){fail('当前浏览器无法保存专属凭证。请允许网站使用本地存储后再打开。');return}
  const read=name=>new Promise((resolve,reject)=>{
    const req=db.transaction('access').objectStore('access').get(name);
    req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
  });
  const write=(name,value)=>new Promise((resolve,reject)=>{
    const tx=db.transaction('access','readwrite');tx.objectStore('access').put(value,name);tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);
  });
  if(!bytes){
    try{
      const saved=await read('master');
      if(saved instanceof Uint8Array && saved.length===32)bytes=saved;
    }catch{}
  }
  if(!bytes){fail(badLink?'专属凭证不正确或链接不完整，请重新打开完整保存的专属网址。':'这个浏览器还没有专属凭证。请第一次使用完整保存的专属网址打开。');return}
  let phase='local';
  try{
    const key=await subtle.importKey('raw',bytes,{name:'AES-GCM'},false,['decrypt']);
    phase='network';info.textContent='正在打开你的专属工作台…';
    const res=await fetch(new URL('app.bin',root),{cache:'no-store',redirect:'error'});
    if(!res.ok)throw Error();
    const sealed=new Uint8Array(await res.arrayBuffer());
    phase='local';
    const data=await subtle.decrypt({name:'AES-GCM',iv:sealed.slice(0,12)},key,sealed.slice(12));
    const app=JSON.parse(new TextDecoder().decode(data));
    await write('master',Uint8Array.from(bytes));bytes.fill(0);bytes=null;
    document.title=app.title;
    $('lockStyles').remove();
    for(const [css,phone] of app.css){
      const style=document.createElement('style');if(phone){style.id='phoneStyle';style.media='not all'}style.textContent=css;document.head.append(style);
    }
    document.body.innerHTML=app.body;
    const source=text=>URL.createObjectURL(new Blob([text],{type:'text/javascript'}));
    const pdf=source(app.worker);
    for(const js of app.scripts){
      const script=document.createElement('script');
      const loaded=new Promise((yes,no)=>{script.onload=yes;script.onerror=no});
      script.src=source(js.replace('assets/vendor/pdf.worker.min.js',pdf));
      document.body.append(script);await loaded;URL.revokeObjectURL(script.src);
    }
  }catch{
    if(bytes)bytes.fill(0);
    if(!$('waitBox')){location.reload();return}
    fail(phase==='network'?'暂时无法连接，请检查网络后刷新重试。':'无法解锁专属工作台。请重新打开完整保存的专属网址。');
  }
})().catch(()=>{const n=document.getElementById('intro');if(n)n.textContent='浏览器无法打开专属工作台，请允许本地存储后重试。'});