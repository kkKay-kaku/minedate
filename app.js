const $=s=>document.querySelector(s),J=(k,d)=>JSON.parse(localStorage.getItem(k))??d,S=(k,v)=>localStorage.setItem(k,JSON.stringify(v));
const API='https://www.googleapis.com/calendar/v3',HOL='zh-tw.taiwan#holiday@group.v.calendar.google.com';
const iso=d=>d.toLocaleDateString('sv'),at=s=>new Date(s+'T00:00'),add=(s,n)=>{const d=at(s);d.setDate(d.getDate()+n);return iso(d)};
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>`&#${c.charCodeAt(0)};`);
const WEEK=['星期日','星期一','星期二','星期三','星期四','星期五','星期六'];
const MOODS=[['','＋'],['😊 開心','😊'],['😌 平靜','😌'],['😴 疲累','😴'],['😣 煩悶','😣']];
const HEAT=['transparent','#E9D6D5','#D8B2B0','#C48E8B','#AB6866','#864342'];
const FLOWER='<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="7" r="4"/><circle cx="17" cy="11" r="4"/><circle cx="15" cy="17" r="4"/><circle cx="9" cy="17" r="4"/><circle cx="7" cy="11" r="4"/><circle cx="12" cy="12" r="2.6" fill="#FAF8F4"/></svg>';

let ev=J('ev',{}),dirty=J('dirty',{}),hol=J('hol',{}),month=iso(new Date()).slice(0,7),day=null,msg='',memoTimer=null,failed=0;
const P=e=>e?.extendedProperties?.private||{};
const rec=d=>ev['d'+d.replaceAll('-','')];
const hStr=d=>(P(rec(d)).h||'').padEnd(5,'0').slice(0,5);
const hCount=d=>[...hStr(d)].filter(c=>c=='1').length;

async function api(path,method='GET',body){
  const t=J('tok');if(!t||t.exp<Date.now())throw{status:401};
  const r=await fetch(API+path,{method,headers:{Authorization:'Bearer '+t.v,'Content-Type':'application/json'},body:body&&JSON.stringify(body)});
  if(!r.ok)throw{status:r.status};return r.status==204?null:r.json();
}
const cal=()=>`/calendars/${encodeURIComponent(J('cal'))}/events`;

function connect(){
  if(!J('cid'))return settings();
  google.accounts.oauth2.initTokenClient({
    client_id:J('cid'),
    scope:'https://www.googleapis.com/auth/calendar.app.created https://www.googleapis.com/auth/calendar.events.public.readonly',
    callback:async r=>{
      if(!r.access_token)return;
      S('tok',{v:r.access_token,exp:Date.now()+(r.expires_in-60)*1000});
      try{
        if(!J('cal')){
          let c=null,created=false;
          try{const l=await api('/users/me/calendarList');c=(l.items||[]).find(x=>x.summary=='手帳')||null}
          catch(e){if(e.status!=403)throw e}
          if(!c){c=await api('/calendars','POST',{summary:'手帳',timeZone:'Asia/Taipei'});created=true}
          S('cal',c.id);
          if(created)msg='已建立「手帳」月曆；若已有舊月曆，可在設定貼上 ID';
        }
        sync();
      }catch(e){msg='找不到或無法建立「手帳」月曆（'+e.status+'），可在設定貼上月曆 ID';render()}
    }
  }).requestAccessToken();
}

function put(e,doSync=true){ev[e.id]=e;dirty[e.id]=e;save();if(doSync)sync(false)}
function del(id){delete ev[id];dirty[id]=null;save();sync(false)}
const save=()=>{try{S('ev',ev);S('dirty',dirty)}catch{msg='本機空間不足'}};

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

async function list(id,a,b){
  let out=[],p='';
  do{
    const r=await api(`/calendars/${encodeURIComponent(id)}/events?singleEvents=true&maxResults=2500&timeMin=${a}T00:00:00%2B08:00&timeMax=${b}T00:00:00%2B08:00${p&&'&pageToken='+p}`);
    out.push(...(r.items||[]));p=r.nextPageToken;
  }while(p);
  return out;
}

async function sync(pull=true){
  if(busy||!J('cal'))return render();
  busy=true;
  try{
    await flush();
    if(pull){
      const a=add(month+'-01',-7),b=add(month+'-01',45);
      const items=await list(J('cal'),a,b),cfg=await api(cal()+'/cfg00').catch(()=>null);
      for(const e of Object.values(ev))if(e.id!='cfg00'&&e.start.date<b&&e.end.date>a)delete ev[e.id];
      for(const e of items.concat(cfg||[]))if(e.start.date)ev[e.id]=e;
      for(const [id,e] of Object.entries(dirty))e?ev[id]=e:delete ev[id];
      save();
      try{for(const h of await list(HOL,a,b))hol[h.start.date]={n:h.summary,d:h.description||''};S('hol',hol)}catch{msg='假日暫時讀不到'}
    }
    msg=failed?`有 ${failed} 筆變更同步失敗，其餘已處理`:Object.keys(dirty).length?'有變更待同步':'已同步';
  }catch(e){msg=e.status==401?'請由右上選單重新連接 Google':'離線中，變更已存本機'}
  busy=false;
  if(!document.activeElement?.matches('input,textarea'))render();
  if(!failed&&Object.keys(dirty).length&&msg=='有變更待同步')sync(false);
}

const ev1=(id,date,end,summary,priv,desc='')=>({id,status:'confirmed',summary,description:desc,start:{date},end:{date:add(end,1)},transparency:'transparent',extendedProperties:{private:priv}});
const tasks=()=>Object.values(ev).filter(e=>P(e).k!='day'&&P(e).k!='cfg').sort((a,b)=>a.start.date.localeCompare(b.start.date)||a.end.date.localeCompare(b.end.date));
const title=e=>(e.summary||'').replace(/^✓ /,'');
const habits=()=>JSON.parse(P(ev.cfg00).h||'["喝水","運動","閱讀","早睡","整理"]');

function setDay(k,v,doSync=true){
  const e=rec(day),p={k:'day',h:'00000',mood:'',tag:'心情',...P(e)};
  let memo=e?.description||'';
  k=='memo'?memo=v:p[k]=v;
  put(ev1('d'+day.replaceAll('-',''),day,day,'📖 每日紀錄',p,memo),doSync);
  if(doSync)render();
}
function flushMemo(doSync=true){
  clearTimeout(memoTimer);memoTimer=null;
  const ta=document.querySelector('textarea[data-f="memo"]');
  if(day&&ta&&ta.value!=(rec(day)?.description||''))setDay('memo',ta.value,doSync);
}
function task(e,t,a,b,note,done){
  put(ev1(e?.id||'t'+Date.now().toString(32),a,b<a?a:b,(done?'✓ ':'')+t,{k:'task',done:done?'1':''},note));
  render();
}

// 計算跨天色條的列索引，避免重疊並撐高週列保留右下角打卡圓點空間
function packBars(weekTasks,days){
  const rows=[],placed=[];
  for(const e of weekTasks){
    const a=Math.max(0,days.indexOf(e.start.date));
    const bi=days.indexOf(e.end.date),b=bi<0?7:bi;
    let r=0;
    while(rows[r]?.some(([x,y])=>a<y&&b>x))r++;
    (rows[r]??=[]).push([a,b]);
    placed.push({e,a,b,r});
  }
  return{placed,count:rows.length};
}

function monthView(){
  const today=iso(new Date()),yr=month.slice(0,4),curM=+month.slice(5,7);
  const first=month+'-01',start=add(first,-((at(first).getDay()+6)%7));
  const mBar=Array.from({length:12},(_,i)=>i+1).map(m=>`<button class="m-btn ${m==curM?'active':''}" data-m="${yr}-${String(m).padStart(2,'0')}">${m}</button>`).join('');
  let cal=`<div class="dow">${[...'一二三四五六日'].map(x=>`<span>${x}</span>`).join('')}</div>`;
  for(let s=start;s.slice(0,7)<=month;s=add(s,7)){
    const days=[0,1,2,3,4,5,6].map(i=>add(s,i)),end=add(s,7);
    const wTasks=tasks().filter(e=>e.start.date<end&&e.end.date>s);
    const {placed,count}=packBars(wTasks,days);
    const hasHol=days.some(d=>hol[d]);
    const barTop=hasHol?42:27;
    const minH=Math.max(76,barTop+count*20+20);
    const cells=days.map(d=>{
      const cnt=hCount(d),bg=HEAT[cnt],dot=cnt?`background:${bg};border-color:${bg}`:'background:transparent';
      return `<div class="cell ${d.startsWith(month)?'':'out'} ${d==today?'today':''}" data-day="${d}">
        <span class="dnum">${+d.slice(8)}</span>
        ${hol[d]?`<span class="hol-lbl">${esc(hol[d].n)}</span>`:''}
        <span class="hdot" style="${dot}"></span>
      </div>`;
    }).join('');
    const bars=placed.map(({e,a,b,r})=>`<span class="bar ${P(e).done?'done':''}" data-edit="${e.id}" style="grid-column:${a+1}/${b+1};grid-row:${r+1}">${esc(title(e))}</span>`).join('');
    cal+=`<div class="week" style="min-height:${minH}px"><div class="week-cells" style="min-height:${minH}px">${cells}</div><div class="week-bars" style="top:${barTop}px">${bars}</div></div>`;
  }
  return `<div class="months" id="months">${mBar}</div><div class="cal-wrap">${cal}</div>`;
}

function dayView(){
  const e=rec(day),p=P(e),names=habits(),h=hStr(day),curTag=p.tag||'心情';
  const dt=at(day),list=tasks().filter(t=>t.start.date<=day&&t.end.date>day);
  const doneCnt=[...h].filter(c=>c=='1').length,totalHabits=names.filter(Boolean).length;
  const moodPair=MOODS.find(m=>m[0]==(p.mood||''))||MOODS[0];
  const flowers=FLOWER.repeat(Math.min(5,Math.max(1,totalHabits||3)));
  return `<div class="day-body">
    <div class="day-head">
      <div class="date-box">
        <div class="date-meta">DAILY LOG · ${WEEK[dt.getDay()]}</div>
        <div class="date-main"><span>${day.replaceAll('-',' / ')}</span>${hol[day]?`<span class="date-hol">${esc(hol[day].n)}</span>`:''}</div>
      </div>
      <div class="mood-wrap">
        <span class="mood-lbl">心情</span>
        <span class="mood-val">${moodPair[1]}</span>
        <select class="mood-sel" data-f="mood" aria-label="心情">${MOODS.map(([v])=>`<option value="${esc(v)}" ${v==(p.mood||'')?'selected':''}>${v||'未選擇'}</option>`).join('')}</select>
      </div>
    </div>
    <div class="notch"></div>
    <div class="sec-h"><span class="sec-h-left">To-do list <span class="flowers">${flowers}</span></span><span class="sec-sub">${list.length} 件</span></div>
    ${list.length?list.map(t=>{
      const endD=add(t.end.date,-1),rng=t.start.date!=endD?`${t.start.date.slice(5).replace('-','/')}–${endD.slice(5).replace('-','/')}`:'';
      return `<div class="todo-item"><input type="checkbox" class="chk-sq" data-done="${t.id}" ${P(t).done?'checked':''}><span class="todo-title ${P(t).done?'done':''}" data-edit="${t.id}">${esc(title(t))}</span>${rng?`<span class="todo-rng">${rng}</span>`:''}</div>`;
    }).join(''):'<div class="empty-hint">今天還沒有待辦，寫在下方自由新增</div>'}
    <form id="new" class="add-form">
      <input type="text" name="t" placeholder="新增待辦…" required>
      <input type="date" name="end" value="${day}" min="${day}" aria-label="結束日期">
      <button class="btn">新增</button>
    </form>
    <div class="notch"></div>
    <div class="sec-h"><span class="sec-h-left">打卡</span><span class="sec-sub">${doneCnt} / ${totalHabits}</span></div>
    <div class="habit-box">
      ${names.map((n,i)=>n?`<label class="habit-row"><input type="checkbox" class="chk-rd" data-habit="${i}" ${h[i]=='1'?'checked':''}><span>${esc(n)}</span></label>`:'').join('')||'<div class="empty-hint">可在右上選單 → 設定自訂習慣（最多 5 項）</div>'}
    </div>
    <div class="notch"></div>
    <div class="sec-h"><span class="sec-h-left">隨手記</span><span class="sec-sub">DOT NOTE</span></div>
    <div class="memo">
      <textarea data-f="memo" placeholder="記下今天的一件小事…">${esc(e?.description)}</textarea>
      <div class="memo-foot">
        <select class="tag-tape" data-f="tag" aria-label="標籤">${['心情','工作','靈感'].map(x=>`<option ${x==curTag?'selected':''}>${x}</option>`).join('')}</select>
      </div>
    </div>
  </div>
  <div class="day-nav">
    <button data-a="prev">← 前一天</button>
    <button data-a="back">回月曆</button>
    <button data-a="next">後一天 →</button>
  </div>`;
}

function render(){
  const today=iso(new Date());
  const yr=month.slice(0,4),mo=month.slice(5,7);
  const sub=day?'DAILY RECORD':'MONTHLY LOG';
  const heading=day?`${day.slice(0,4)} 年 ${+day.slice(5,7)} 月`:`${yr} · ${mo} 月`;
  $('#app').innerHTML=`
    <div class="idx-tabs">
      <button class="idx-tab m ${!day?'active':''}" data-a="back">月</button>
      <button class="idx-tab d ${day==today?'active':''}" data-a="today">今日</button>
    </div>
    <div class="banner">
      <div class="brand">
        <img class="logo" src="icon-192.png" alt="手帳 Logo">
        <div class="b-title"><span class="b-sub">${sub}</span><span class="b-main">${heading}</span></div>
      </div>
      <button class="menu-btn" data-a="menu" aria-label="打開選單">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg>
      </button>
    </div>
    <div class="status"><span>${msg?`<span class="status-dot"></span>${esc(msg)}`:'&nbsp;'}</span><span>${J('cal')?'雲端已綁定':'本機模式'}</span></div>
    ${day?dayView():monthView()}`;
  const mb=$('#months');
  if(mb){const act=mb.querySelector('.active');if(act)mb.scrollLeft=act.offsetLeft-mb.clientWidth/2+act.clientWidth/2}
}

function dialog(titleTxt,html,ok){
  const d=$('#dlg');
  d.innerHTML=`<form method="dialog"><h3>${titleTxt}</h3>${html}${ok?'<div class="dlg-actions"><button class="btn ghost" value="no" formnovalidate>取消</button><button class="btn" value="ok">儲存</button></div>':'<div class="dlg-actions"><button class="btn ghost" value="no" formnovalidate>關閉</button></div>'}</form>`;
  d.onclose=()=>{if(ok&&d.returnValue=='ok')ok(d.querySelector('form').elements)};
  d.returnValue='';d.showModal();
}

function menu(){
  dialog('手帳選單',`<div class="menu-list">
    <button class="btn" type="button" data-mact="connect">連接 Google 月曆</button>
    <button class="btn ghost" type="button" data-mact="sync">立即同步</button>
    <button class="btn ghost" type="button" data-mact="set">設定（ID／習慣名稱）</button>
  </div>`,null);
  $('#dlg').querySelectorAll('[data-mact]').forEach(b=>b.onclick=()=>{
    $('#dlg').close();
    const a=b.dataset.mact;
    if(a=='connect')connect();
    else if(a=='sync')sync();
    else if(a=='set')settings();
  });
}

function edit(id){
  const e=ev[id];if(!e)return;
  dialog('編輯待辦',`<p><input type="text" name="t" value="${esc(title(e))}" required></p>
    <p class="date-pair"><input type="date" name="a" value="${e.start.date}" required><span>到</span><input type="date" name="b" value="${add(e.end.date,-1)}" required></p>
    <p><textarea name="n" placeholder="備註">${esc(e.description)}</textarea></p>
    <label class="chk-line"><input type="checkbox" class="chk-sq" name="done" ${P(e).done?'checked':''}>標記為完成</label>
    <label class="chk-line"><input type="checkbox" class="chk-sq" name="rm">刪除這筆待辦</label>`,
    f=>{if(f.rm.checked){del(id);render()}else task(e,f.t.value,f.a.value,f.b.value,f.n.value,f.done.checked)});
}

function settings(){
  const n=habits();
  dialog('設定',`<p>OAuth 用戶端 ID<br><input type="text" name="cid" value="${esc(J('cid',''))}" placeholder="xxxx.apps.googleusercontent.com"></p>
    <p>月曆 ID（自動填入；雙裝置請保持相同）<br><input type="text" name="cal" value="${esc(J('cal',''))}"></p>
    <p>習慣名稱（最多 5 項，留空則隱藏）<br>${[0,1,2,3,4].map(i=>`<input type="text" name="h${i}" value="${esc(n[i]||'')}" placeholder="習慣 ${i+1}" style="margin-top:4px">`).join('')}</p>`,
    f=>{
      S('cid',f.cid.value.trim());S('cal',f.cal.value.trim()||null);
      const names=[0,1,2,3,4].map(i=>f['h'+i].value.trim());
      if(JSON.stringify(names)!=JSON.stringify(n))put(ev1('cfg00','2000-01-01','2000-01-01','手帳設定',{k:'cfg',h:JSON.stringify(names)}));
      render();
    });
}

document.addEventListener('click',x=>{
  if(x.target.closest('dialog'))return;
  const bar=x.target.closest('[data-edit]');
  if(bar)return edit(bar.dataset.edit);
  const cell=x.target.closest('[data-day]');
  if(cell){flushMemo(false);day=cell.dataset.day;month=day.slice(0,7);return render()}
  const mb=x.target.closest('[data-m]');
  if(mb){month=mb.dataset.m;render();return sync()}
  const act=x.target.closest('[data-a]');
  if(!act)return;
  const a=act.dataset.a;
  if(a=='menu')return menu();
  flushMemo(false);
  const n=a=='prev'?-1:1;
  if(a=='back')day=null;
  else if(a=='today'){const t=iso(new Date());day=t;month=t.slice(0,7)}
  else if(day){day=add(day,n);month=day.slice(0,7)}
  render();sync();
});

document.addEventListener('input',x=>{
  const t=x.target;
  if(t.closest('dialog')||t.dataset.f!='memo')return;
  clearTimeout(memoTimer);
  memoTimer=setTimeout(()=>setDay('memo',t.value,false),400);
});

document.addEventListener('change',x=>{
  const t=x.target,d=t.dataset;
  if(t.closest('dialog'))return;
  if(d.f=='memo'){clearTimeout(memoTimer);memoTimer=null;setDay('memo',t.value)}
  else if(d.f)setDay(d.f,t.value);
  if(d.habit!==undefined){const h=[...hStr(day)];h[d.habit]=t.checked?'1':'0';setDay('h',h.join(''))}
  if(d.done){const e=ev[d.done];task(e,title(e),e.start.date,add(e.end.date,-1),e.description,t.checked)}
});

document.addEventListener('submit',x=>{
  if(x.target.id!='new')return;
  x.preventDefault();
  const f=x.target.elements;
  task(null,f.t.value,day,f.end.value||day,'',false);
});

addEventListener('online',()=>sync());
addEventListener('pagehide',()=>flushMemo(false));
document.addEventListener('visibilitychange',()=>{
  if(document.visibilityState=='hidden')flushMemo(false);
  else if(document.visibilityState=='visible')sync();
});
if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js');
render();sync();
