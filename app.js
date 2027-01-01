const $=s=>document.querySelector(s),J=(k,d)=>JSON.parse(localStorage.getItem(k))??d,S=(k,v)=>localStorage.setItem(k,JSON.stringify(v));
const API='https://www.googleapis.com/calendar/v3',HOL='zh-tw.taiwan#holiday@group.v.calendar.google.com';
const iso=d=>d.toLocaleDateString('sv'),at=s=>new Date(s+'T00:00'),add=(s,n)=>{const d=at(s);d.setDate(d.getDate()+n);return iso(d)};
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>`&#${c.charCodeAt(0)};`);
let ev=J('ev',{}),dirty=J('dirty',{}),hol=J('hol',{}),month=iso(new Date()).slice(0,7),day=null,msg='',memoTimer=null,failed=0;
const P=e=>e?.extendedProperties?.private||{};
const hStr=d=>(P(rec(d)).h||'').padEnd(5,'0').slice(0,5);
async function api(path,method='GET',body){
  const t=J('tok');if(!t||t.exp<Date.now())throw{status:401};
  const r=await fetch(API+path,{method,headers:{Authorization:'Bearer '+t.v,'Content-Type':'application/json'},body:body&&JSON.stringify(body)});
  if(!r.ok)throw{status:r.status};return r.status==204?null:r.json();
}
const cal=()=>`/calendars/${encodeURIComponent(J('cal'))}/events`;
function connect(){
  if(!J('cid'))return settings();
  google.accounts.oauth2.initTokenClient({client_id:J('cid'),scope:'https://www.googleapis.com/auth/calendar.app.created https://www.googleapis.com/auth/calendar.events.public.readonly',
    callback:async r=>{if(!r.access_token)return;S('tok',{v:r.access_token,exp:Date.now()+(r.expires_in-60)*1000});
      try{if(!J('cal')){
        let c=null,created=false;
        try{const l=await api('/users/me/calendarList');c=(l.items||[]).find(x=>x.summary=='手帳')||null}
        catch(e){if(e.status!=403)throw e}
        if(!c){c=await api('/calendars','POST',{summary:'手帳',timeZone:'Asia/Taipei'});created=true}
        S('cal',c.id);
        if(created)msg='已建立「手帳」月曆；若已有舊月曆，可在設定貼上月曆 ID'}
        sync()}catch(e){msg='找不到或無法建立「手帳」月曆（'+e.status+'），可在設定貼上月曆 ID';render()}}}).requestAccessToken();
}
// 寫入先存本機，連線時再送出；固定 ID 可避免重複建立
function put(e,doSync=true){ev[e.id]=e;dirty[e.id]=e;save();if(doSync)sync(false)}
function del(id){delete ev[id];dirty[id]=null;save();sync(false)}
const save=()=>{try{S('ev',ev);S('dirty',dirty)}catch{msg='本機空間已滿，請移除或縮小封面圖片'}};
let busy;
async function flush(){
  failed=0;
  for(const [id,e] of Object.entries(dirty)){
    try{
      if(!e)await api(cal()+'/'+id,'DELETE').catch(x=>{if(![404,410].includes(x.status))throw x});
      else await api(cal()+'/'+id,'PUT',e).catch(x=>{if(x.status!=404)throw x;return api(cal(),'POST',e)});
      if(dirty[id]===e)delete dirty[id];
    }catch(err){
      if(err.status==401)throw err;
      failed++;
    }finally{save()}
  }
}
async function list(id,a,b){let out=[],p='';do{const r=await api(`/calendars/${encodeURIComponent(id)}/events?singleEvents=true&maxResults=2500&timeMin=${a}T00:00:00%2B08:00&timeMax=${b}T00:00:00%2B08:00${p&&'&pageToken='+p}`);out.push(...(r.items||[]));p=r.nextPageToken}while(p);return out}
async function sync(pull=true){
  if(busy||!J('cal'))return render();busy=true;
  try{
    await flush();
    if(pull){const a=add(month+'-01',-7),b=add(month+'-01',45);
      const items=await list(J('cal'),a,b),cfg=await api(cal()+'/cfg00').catch(()=>null);
      for(const e of Object.values(ev))if(e.id!='cfg00'&&e.start.date<b&&e.end.date>a)delete ev[e.id];
      for(const e of items.concat(cfg||[]))if(e.start.date)ev[e.id]=e;
      for(const [id,e] of Object.entries(dirty))e?ev[id]=e:delete ev[id];save();
      try{for(const h of await list(HOL,a,b))hol[h.start.date]={n:h.summary,d:h.description||''};S('hol',hol)}catch{msg='假日暫時讀不到'}
    }
    msg=failed?`有 ${failed} 筆變更同步失敗，其餘已處理`:Object.keys(dirty).length?'有變更待同步':'已同步';
  }catch(e){msg=e.status==401?'請重新連接 Google':'目前離線或同步失敗，變更已存本機'}
  busy=false;if(!document.activeElement?.matches('input,textarea'))render();
  if(!failed&&Object.keys(dirty).length&&msg=='有變更待同步')sync(false);
}
const ev1=(id,date,end,summary,priv,desc='')=>({id,status:'confirmed',summary,description:desc,start:{date},end:{date:add(end,1)},transparency:'transparent',extendedProperties:{private:priv}});
const tasks=()=>Object.values(ev).filter(e=>P(e).k!='day'&&P(e).k!='cfg').sort((a,b)=>a.start.date.localeCompare(b.start.date));
const title=e=>(e.summary||'').replace(/^✓ /,'');
const habits=()=>JSON.parse(P(ev.cfg00).h||'["喝水","運動","閱讀","早睡","整理"]');
const rec=d=>ev['d'+d.replaceAll('-','')];
function setDay(k,v,doSync=true){const e=rec(day),p={k:'day',h:'00000',mood:'',tag:'心情',...P(e)};let memo=e?.description||'';k=='memo'?memo=v:p[k]=v;put(ev1('d'+day.replaceAll('-',''),day,day,'📖 每日紀錄',p,memo),doSync);if(doSync)render()}
function flushMemo(doSync=true){clearTimeout(memoTimer);memoTimer=null;const ta=document.querySelector('textarea[data-f="memo"]');if(day&&ta&&ta.value!=(rec(day)?.description||''))setDay('memo',ta.value,doSync)}
function task(e,t,a,b,note,done){put(ev1(e?.id||'t'+Date.now().toString(32),a,b<a?a:b,(done?'✓ ':'')+t,{k:'task',done:done?'1':''},note));render()}
function monthView(){
  const first=month+'-01',start=add(first,-((at(first).getDay()+6)%7));
  let h=`<div class="week dow" style="min-height:0">${[...'一二三四五六日'].map(x=>`<span>週${x}</span>`).join('')}</div>`;
  for(let s=start;s.slice(0,7)<=month;s=add(s,7)){
    const days=[0,1,2,3,4,5,6].map(i=>add(s,i)),end=add(s,7);
    h+='<div class="week">'+days.map((d,i)=>`<b class="daynum" data-day="${d}" style="grid-area:1/${i+1};opacity:${d.startsWith(month)?1:.4}">${+d.slice(8)}</b>`).join('')
      +days.map((d,i)=>hol[d]?`<span class="bar hol" data-day="${d}" style="grid-area:2/${i+1}">${esc(hol[d].n)}</span>`:'').join('')
      +tasks().filter(e=>e.start.date<end&&e.end.date>s).map(e=>{const a=Math.max(0,days.indexOf(e.start.date)),b=days.indexOf(e.end.date);return `<span class="bar ${P(e).done?'done':''}" data-edit="${e.id}" style="grid-column:${a+1}/${b<0?8:b+1}">${esc(title(e))}</span>`}).join('')+'</div>';
  }
  return h;
}
function dayView(){
  const e=rec(day),p=P(e),names=habits(),h=hStr(day),curTag=p.tag||'心情';
  const list=tasks().filter(t=>t.start.date<=day&&t.end.date>day);
  const colors=['#fff','#F7C5C4','#EB7A77','#CB5B59','#AB3B3A','#64363C'],m=day.slice(0,7);
  let heat='<i style="border:0"></i>'.repeat((at(m+'-01').getDay()+6)%7);
  for(let d=m+'-01';d.startsWith(m);d=add(d,1))heat+=`<i title="${d}" style="background:${colors[[...hStr(d)].filter(c=>c=='1').length]}"></i>`;
  return `<h1>${day.replace(/(\d+)-0?(\d+)-0?(\d+)/,'$1年$2月$3日')} ${esc(hol[day]?.n)}</h1>
  <label>心情 <select data-f="mood">${['','😊 開心','😌 平靜','😴 疲累','😣 煩悶'].map(x=>`<option ${x==p.mood?'selected':''}>${x}</option>`).join('')}</select></label>
  <h2>今日待辦</h2>${list.map(t=>`<div class="row"><input type="checkbox" data-done="${t.id}" ${P(t).done?'checked':''}><span data-edit="${t.id}" style="${P(t).done?'text-decoration:line-through':''}">${esc(title(t))}</span></div>`).join('')}
  <form id="new" class="row"><input name="t" placeholder="新增待辦" required style="flex:1;min-width:0">到<input name="end" type="date" value="${day}" min="${day}"><button>新增</button></form>
  <div class="cols"><section><h2>習慣打卡</h2>${names.map((n,i)=>n?`<label><input type="checkbox" data-habit="${i}" ${h[i]=='1'?'checked':''}>${esc(n)}</label>`:'').join('')}</section>
  <section><h2>本月打卡紀錄</h2><div class="heat">${heat}</div></section></div>
  <h2>隨手記</h2><div class="memo"><textarea data-f="memo">${esc(e?.description)}</textarea><select class="tag" data-f="tag">${['心情','工作','靈感'].map(x=>`<option ${x==curTag?'selected':''}>${x}</option>`).join('')}</select></div>`;
}
function render(){
  $('#cover').style.backgroundImage=J('cover')?`url(${J('cover')})`:'';
  $('#app').innerHTML=`<header><h1>${day?'<button data-a="back">回月曆</button>':month.replace('-','年 ')+'月'}</h1><button data-a="prev">前一${day?'天':'月'}</button><button data-a="today">今天</button><button data-a="next">後一${day?'天':'月'}</button><button data-a="connect">連接 Google</button><button data-a="set">設定</button></header><small>${msg}</small>${day?dayView():monthView()}<dialog></dialog>`;
}
function dialog(html,ok){const d=$('dialog');d.innerHTML=`<form method="dialog">${html}<div class="row"><button value="ok">儲存</button><button value="no" formnovalidate>取消</button></div></form>`;d.onclose=()=>d.returnValue=='ok'&&ok(d.querySelector('form').elements);d.returnValue='';d.showModal()}
function edit(id){const e=ev[id];dialog(`<p><input name="t" value="${esc(title(e))}" required></p><p><input type="date" name="a" value="${e.start.date}" required> 到 <input type="date" name="b" value="${add(e.end.date,-1)}" required></p><p><textarea name="n" placeholder="備註">${esc(e.description)}</textarea></p><label><input type="checkbox" name="done" ${P(e).done?'checked':''}>完成</label><label><input type="checkbox" name="rm">刪除這筆待辦</label>`,f=>{if(f.rm.checked){del(id);render()}else task(e,f.t.value,f.a.value,f.b.value,f.n.value,f.done.checked)})}
function resizeCover(img,maxW,maxH,q){
  const s=Math.min(1,maxW/img.width,maxH/img.height),c=document.createElement('canvas');
  c.width=Math.max(1,Math.round(img.width*s));c.height=Math.max(1,Math.round(img.height*s));
  c.getContext('2d').drawImage(img,0,0,c.width,c.height);
  return c.toDataURL('image/jpeg',q);
}
function settings(){const n=habits();dialog(`<p>OAuth 用戶端 ID<br><input name="cid" value="${esc(J('cid',''))}"></p><p>月曆 ID（自動填入）<br><input name="cal" value="${esc(J('cal',''))}"></p><p>習慣名稱<br>${[0,1,2,3,4].map(i=>`<input name="h${i}" value="${esc(n[i])}">`).join('<br>')}</p><p>封面圖片<br><input type="file" name="img" accept="image/*"></p>`,async f=>{S('cid',f.cid.value.trim());S('cal',f.cal.value.trim()||null);
  const names=[0,1,2,3,4].map(i=>f['h'+i].value.trim());if(JSON.stringify(names)!=JSON.stringify(n))put(ev1('cfg00','2000-01-01','2000-01-01','手帳設定',{k:'cfg',h:JSON.stringify(names)}));
  const file=f.img.files[0];if(file){try{const i=await createImageBitmap(file);
    try{S('cover',resizeCover(i,1000,600,.72))}catch{S('cover',resizeCover(i,640,400,.6))}
  }catch{msg='封面圖片過大或無法讀取，請換一張較小的圖片'}}render()})}
document.addEventListener('click',x=>{
  if(x.target.closest('dialog'))return;const d=x.target.dataset,a=d.a;
  if(d.edit)return edit(d.edit);
  if(d.day){flushMemo(false);day=d.day;return render()}
  if(!a)return;if(a=='connect')return connect();if(a=='set')return settings();
  flushMemo(false);
  const n=a=='prev'?-1:1;
  if(a=='back')day=null;else if(a=='today'){const t=iso(new Date());month=t.slice(0,7);if(day)day=t}
  else if(day){day=add(day,n);month=day.slice(0,7)}else month=add(month+'-15',n*30).slice(0,7);
  render();sync();
});
document.addEventListener('input',x=>{const t=x.target;if(t.closest('dialog')||t.dataset.f!='memo')return;
  clearTimeout(memoTimer);memoTimer=setTimeout(()=>setDay('memo',t.value,false),400);
});
document.addEventListener('change',x=>{const t=x.target,d=t.dataset;if(t.closest('dialog'))return;
  if(d.f=='memo'){clearTimeout(memoTimer);memoTimer=null;setDay('memo',t.value)}
  else if(d.f)setDay(d.f,t.value);
  if(d.habit!==undefined){const h=[...hStr(day)];h[d.habit]=t.checked?'1':'0';setDay('h',h.join(''))}
  if(d.done){const e=ev[d.done];task(e,title(e),e.start.date,add(e.end.date,-1),e.description,t.checked)}
});
document.addEventListener('submit',x=>{if(x.target.id!='new')return;x.preventDefault();const f=x.target.elements;task(null,f.t.value,day,f.end.value||day,'',false)});
addEventListener('online',()=>sync());
addEventListener('pagehide',()=>flushMemo(false));
document.addEventListener('visibilitychange',()=>{if(document.visibilityState=='hidden')flushMemo(false)});
if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js');
render();sync();
