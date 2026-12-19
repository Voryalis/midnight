'use strict';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const text=e=>(e?.innerText||((e?.type==='button'||e?.type==='submit')&&e.value)||'').normalize('NFKC').replace(/[\s\u200b-\u200f\u2060\ufeff]+/g,'').toLowerCase();
const visible=e=>e&&e.isConnected&&e.getClientRects().length&&getComputedStyle(e).visibility==='visible'&&getComputedStyle(e).opacity!=='0';
const enabled=e=>visible(e)&&!e.closest(':disabled,[disabled],[aria-disabled="true"],.disabled,.unavailable,.sold-out')&&getComputedStyle(e).pointerEvents!=='none';
const seen=selector=>[...document.querySelectorAll(selector)].filter(visible);
const check=(v,msg)=>{if(!v)throw Error(msg);return v;};
async function wait(read,msg,ms=8500){
  const limit=Date.now()+ms;
  do{const ok=read();if(ok)return ok;await sleep(100);}while(Date.now()<limit);
  throw Error(msg);
}
function options(re,normalize=text){
  const hits=seen('button,a,div,li,span,dd,dt,b,strong,i,em,h4,view,text,label,p,td,section,input[type=button],input[type=submit],uni-view,uni-text,uni-button,[role=button],[role=tab],[role=option]').filter(e=>re.test(normalize(e))&&!inactivePage(e));
  const leaves=hits.filter(a=>!hits.some(b=>a!==b&&a.contains(b)));
  return [...new Set(leaves.map(e=>{
    const button=e.closest('button,a,[role=button],[role=tab],[role=option],label,uni-button');
    return button&&re.test(normalize(button))?button:e;
  }))];
}
function pick(re){
  const hits=options(re);
  return hits.length===1?hits[0]:null;
}
function selected(e){
  if(!e)return false;
  const label=text(e);
  // A label and the tile drawing the highlight may be different nodes.
  // Never borrow a highlight from a group containing other choices.
  for(let i=0;e&&i<5;i++,e=e.parentElement){
    if(i&&text(e)!==label)break;
    if(e.matches('[aria-selected=true],[aria-pressed=true],[aria-checked=true],.active,.checked,.selected,.is-selected,.is-active,.is-checked'))return true;
    const c=getComputedStyle(e).backgroundColor.match(/^rgba?\((\d+),?\s+(\d+),?\s+(\d+)(?:[,/]\s*([\d.]+))?\)/);
    if(c&&Number(c[4]??1)>0.5&&+c[1]<110&&+c[2]>150&&+c[3]>150&&Math.abs(c[2]-c[3])<50)return true;
  }
  return false;
}
const currentText=()=>text(document.body);
const region=()=>/regionselection|区域选择|选择区域|chooseschool|选择校区/.test(currentText())&&pick(/^徐特立馆$/);
function seminarTile(){
  if(location.pathname!=='/h5/index.html'||location.hash!=='#/home')return null;
  return pick(/^(?:seminarroomreservation|研讨间预约)$/);
}
const slider=()=>/seminarroomappointments|研讨间预约|selectatime|选择时间/.test(currentText())&&readTimes();
const school=()=>pick(/^徐特立馆$/);
function floor(){
  const hits=options(/^一层$/).filter(e=>{
    const parent=text(e.parentElement);
    return !/review一层floorplan|查看一层平面图/.test(parent)||parent.length>30;
  });
  return hits.length===1?hits[0]:null;
}
const confirmButton=()=>pick(/^(?:confirm|确定|确认)$/);
function inactivePage(e){
  for(let parent=e.parentElement;parent;parent=parent.parentElement){
    if(parent.matches?.('[hidden],[inert],[aria-hidden=true]')||getComputedStyle(parent).opacity==='0')return true;
  }
  return false;
}
const roomLabel=e=>text(e).replace(/[‐‑‒–—−]/g,'-');
function roomOptions(n){
  const capacity=ROOMS.find(([id])=>id===n)[1];
  return options(new RegExp('^南-'+n+'[(]'+capacity+'人间[)]$'),roomLabel);
}
function room(n){
  const hits=roomOptions(n);
  return hits.length===1?hits[0]:null;
}
async function waitRoom(n){
  try{
    return await wait(()=>ready()&&room(n),'room',8500);
  }catch{
    const count=roomOptions(n).length;
    const labels=[...new Set(roomLabel(document.body).match(/南-\d{1,2}[(]\d{1,2}人间[)]/g)||[])];
    const reason=count>1?count+' matching controls':count?'page still loading':'no matching control';
    throw Error('南-'+n+' · '+reason+'. Page labels: '+(labels.slice(0,10).join(', ')||'none recognized'));
  }
}
// Browser-local captions can lag behind Beijing at midnight. Match the absolute
// month and day and check the full year again on the application summary.
const tileDate=/^(?:(\d{4})[-/年])?(\d{1,2})[-/月](\d{1,2})日?(?:today|tomorrow|aftertomorrow|dayaftertomorrow|今天|今日|明天|明日|后天|後天|后日|後日)$/;
function dateOptions(){
  return options(tileDate).map(el=>{
    const [,year,m,d]=text(el).match(tileDate);
    return {el,year,day:m.padStart(2,'0')+'-'+d.padStart(2,'0')};
  });
}
function dateButton(p){
  const matches=dateOptions().filter(x=>x.day===p.visit.slice(5)&&(!x.year||x.year===p.visit.slice(0,4)));
  return matches.length===1?matches[0].el:null;
}
function dateSelected(p){
  const target=dateButton(p);
  return !!target&&selected(target)&&dateOptions().filter(x=>selected(x.el)).length===1;
}
async function chooseDate(p){
  try{
    await choose(()=>dateButton(p),'date '+p.visit);
    check(dateSelected(p),'The date selection is ambiguous.');
  }catch(e){
    const choices=dateOptions().map(x=>x.day+(selected(x.el)?' selected':'')).join(', ');
    throw Error(e.message+' Visible dates: '+(choices||'none recognized')+'.');
  }
}
const ready=()=>!seen('[aria-busy=true],.van-loading,.el-loading-mask').length&&!/加载中|loading\.\.\./.test(currentText());
const conflict=()=>/该时段已被预约|该时间段已被预约|当前时间段不可预约|thistimeslotisunavailable|thistimeslotisalreadybooked/.test(currentText());
const request=(p,type,more={})=>chrome.runtime.sendMessage({id:p.id,state:p.state,type,...more});
async function choose(read,name){
  const e=await wait(read,'Missing '+name);
  if(!selected(e)){
    check(enabled(e),name+' is disabled.');e.click();await sleep(210);
  }
  try{
    await wait(()=>selected(read())&&ready(),'Cannot verify '+name,5000);
  }catch{
    const current=read();
    const reason=!current?'control disappeared or is duplicated':!selected(current)?'no selected highlight detected':'page still loading';
    throw Error('Cannot verify '+name+' ('+reason+').');
  }
}
function readTimes(){
  const m=currentText().match(/(?:starttime|开始时间):?\[?(\d{1,2}:\d{2})\]?(?:endtime|结束时间):?\[?(\d{1,2}:\d{2})/);
  return m?[minutes(m[1].padStart(5,'0')),minutes(m[2].padStart(5,'0'))]:null;
}
function handles(){
  for(const s of ['input[type=range]','[role=slider]','.irs-handle','.irs-slider','.vue-slider-dot','.van-slider__button-wrapper','.noUi-handle','.el-slider__button-wrapper','.weui-slider__handler','.slider-handle']){
    const pair=seen(s);
    if(pair.length===2)return pair.sort((a,b)=>a.getBoundingClientRect().left-b.getBoundingClientRect().left);
  }
  return null;
}
function setValue(input,value){
  const proto=input instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:input instanceof HTMLSelectElement?HTMLSelectElement.prototype:HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto,'value').set.call(input,value);
  for(const type of ['input','change'])input.dispatchEvent(new Event(type,{bubbles:true}));
  input.blur();
}
function point(el){const b=el.getBoundingClientRect();return [b.left+b.width/2,b.top+b.height/2];}
async function drag(h,x,y,dx,mode){
  const emit=(kind,px)=>{
    const data={clientX:px,clientY:y,bubbles:true,cancelable:true,button:0,buttons:kind==='up'?0:1,view:window};
    const ev=mode==='pointer'?new PointerEvent('pointer'+kind,{...data,pointerId:1,isPrimary:true,pointerType:'mouse'}):new MouseEvent('mouse'+kind,data);
    h.dispatchEvent(ev);
  };
  emit('down',x);
  try{
    for(let i=1;i<=5;i++){await sleep(22);emit('move',x+dx*i/5);}
    await sleep(45);
  }finally{emit('up',x+dx);}
}
const showTimes=times=>times?times.map(t=>String(Math.floor(t/60)).padStart(2,'0')+':'+String(t%60).padStart(2,'0')).join('–'):'unreadable';
async function setIntervalOnPage(p){
  const target=[minutes(p.start),minutes(p.end)];
  const initial=check(readTimes(),'No time labels.');
  let current=initial,kind='unknown',last='none';
  const modes=['mouse','pointer','keys'],blocked=new Set(),visits=new Map();
  const exact=()=>current.every((v,i)=>v===target[i]);
  // Alternate handles so a duration cap can slide the window across the day.
  for(let turn=0;turn<32&&!exact();turn++){
    const order=target[0]<current[0]?[0,1]:[1,0];
    const index=order.find(i=>current[i]!==target[i]&&!blocked.has(i));
    if(index===undefined)break;
    const pair=check(handles(),'Cannot identify two time slider handles.');
    const h=pair[index],delta=target[index]-current[index];
    check(enabled(h),'The time slider is locked.');
    const native=h.matches('input[type=range]');
    kind=native?'range':String(h.className||h.tagName||'slider').replace(/[^a-zA-Z0-9 _-]/g,'').slice(0,40);
    const key=current.join('/')+'#'+index;
    const attempt=visits.get(key)||0;
    if(attempt>=(native?1:modes.length)){blocked.add(index);continue;}
    visits.set(key,attempt+1);
    last=native?'range':modes[attempt];
    if(native){
      const ratio=(Number(pair[1].value)-Number(pair[0].value))/(current[1]-current[0]);
      check(Number.isFinite(ratio)&&ratio>0,'Cannot calibrate range values.');
      setValue(h,String(Number(h.value)+delta*ratio));
    }else if(last==='keys'){
      const key=delta>0?'ArrowRight':'ArrowLeft';
      for(const type of ['keydown','keyup'])h.dispatchEvent(new KeyboardEvent(type,{key,code:key,bubbles:true,cancelable:true}));
    }else{
      const [x,y]=point(h),scale=(point(pair[1])[0]-point(pair[0])[0])/(current[1]-current[0]);
      check(Number.isFinite(scale)&&scale>0,'Cannot calibrate the slider.');
      await drag(h,x,y,delta*scale,last);
    }
    await sleep(180);
    if(conflict())return false;
    const next=check(readTimes(),'Missing slider time labels.');
    if(next.some((v,i)=>v!==current[i])){
      blocked.clear();
      if(!native&&last==='pointer')modes.splice(0,2,'pointer','mouse');
    }
    else if(native||attempt===modes.length-1)blocked.add(index);
    current=next;
  }
  if(exact())return true;
  throw Error('Requested '+showTimes(target)+' · BIT started '+showTimes(initial)+' · stopped '+showTimes(current)+' · '+kind+' / '+last+(blocked.has(1)&&current[1]<target[1]?' · End handle stopped short. Check available hours and browser time zone.':'')+' No booking sent.');
}
async function advance(p,button,extra,verify){
  check(enabled(button),'The required button is disabled.');
  const next=await request(p,'advance',extra);
  if(!next?.id)return null;
  if(!enabled(button)||!verify()){
    await request(next,'stop',{why:'Page changed before click. Verify the page.'});return null;
  }
  button.click();await sleep(220);return next;
}
async function regionStep(p){
  await wait(()=>region()||seminarTile(),'Region selection unavailable. Check your login and saved page.');
  if(!region()){
    const tile=seminarTile();
    check(enabled(tile),'Seminar room reservation is unavailable.');
    tile.click();
    await wait(region,'The seminar room link did not open Region selection.');
  }
  await chooseDate(p);
  await choose(school,'campus 徐特立馆');
  await choose(floor,'floor 一层');
  if(!dateSelected(p))await chooseDate(p);
  let seed;
  for(const n of p.rooms){
    if(!room(n)&&enabled(pick(/^(?:查看更多|viewmore|seemore|more)$/))){
      pick(/^(?:查看更多|viewmore|seemore|more)$/).click();await sleep(300);
    }
    check(room(n),'Room list incomplete. Missing 南-'+n);
    if(enabled(room(n))){seed=n;break;}
  }
  check(seed,'No eligible rooms on the region screen.');
  await choose(()=>room(seed),'南-'+seed);
  const c=check(confirmButton(),'Missing or duplicate region Confirm button.');
  check(selected(school())&&selected(floor())&&dateSelected(p)&&selected(room(seed)),'Campus, floor, date or room changed before region confirmation.');
  return advance(p,c,{},()=>region()&&selected(school())&&selected(floor())&&dateSelected(p)&&selected(room(seed))&&confirmButton()===c);
}
async function roomStep(p){
  await wait(slider,'Time slider not found. Check the appointment page.');
  for(const n of p.rooms){
    const b=await waitRoom(n);
    if(!enabled(b))continue;
    await choose(()=>room(n),'南-'+n);
    await chooseDate(p);
    await sleep(180);
    if(conflict()||!enabled(room(n)))continue;
    if(!await setIntervalOnPage(p))continue;
    await sleep(210);
    if(conflict())continue;
    const c=confirmButton();
    const verify=()=>{
      const t=readTimes();return ready()&&dateSelected(p)&&enabled(room(n))&&selected(room(n))&&
        ROOMS.filter(([i])=>selected(room(i))).length===1&&t&&t[0]===minutes(p.start)&&t[1]===minutes(p.end)&&
        !conflict()&&enabled(c)&&confirmButton()===c;
    };
    check(verify(),'Could not confirm the requested room, date and hours.');
    return advance(p,c,{room:n},verify);
  }
  throw Error('No matching room was available for that interval.');
}
const finalButton=()=>pick(/^(?:appointmentnow|立即预约|马上预约)$/);
const addButton=()=>pick(/^(?:add|添加)$/);
const labels={topic:/^主题$|^topic$|^研讨主题$|^预约主题$/,content:/^(applicationcontent|申请内容|申请事由)$/,phone:/^(phone|手机号|手机号码|联系电话|电话)$/,yes:/^(yes|是)$/,no:/^(no|否)$/};
const memberLabel=()=>pick(/^(?:participatingmembers|参与成员|参与人员|参加成员|参与人)(?:[(]可添加\d+[-–~至]\d+人[)])?$/);
function inputs(){
  return seen('input,textarea').filter(e=>['text','number','tel','textarea','search'].includes(e.type)&&!e.readOnly&&!e.disabled);
}
function linked(label,all){
  if(!label)return null;
  let e=label;
  for(let i=0;i<5&&e;i++,e=e.parentElement){
    const hits=all.filter(x=>e.contains(x));if(hits.length===1)return hits[0];
    if(hits.length>1)return null;
  }
  return null;
}
function formFields(){
  const all=inputs();
  const ids=all.filter(f=>/学工号|学号|工号|student.?id|member.?id|student.?number/i.test(f.placeholder||''));
  const member=ids.length===1?ids[0]:linked(addButton(),all);
  const topic=linked(pick(labels.topic),all),content=linked(pick(labels.content),all),phone=linked(pick(labels.phone),all);
  if(!member||!topic||!content||!phone||new Set([member,topic,content,phone]).size!==4)return null;
  if(content.tagName!=='TEXTAREA')return null;
  return {member,topic,content,phone};
}
function formPage(){
  return memberLabel()&&addButton()&&finalButton()&&formFields()&&
    !seen('input[type=password],input[autocomplete=one-time-code]').length&&!/验证码|captcha/.test(currentText());
}
function summaryMatches(p){
  const s=currentText();
  const dates=[...s.matchAll(/(20\d\d)[-\/]([01]\d)[-\/]([0-3]\d)/g)].map(m=>m.slice(1).join('-'));
  const rooms=[...document.body.innerText.normalize('NFKC').matchAll(/南\s*-\s*(\d+)/g)].map(m=>Number(m[1]));
  return dates.includes(p.visit)&&dates.every(v=>v===p.visit)&&rooms.includes(p.room)&&rooms.every(n=>n===p.room)&&
    /徐特立馆[-—–]?一层[-—–]?南-/.test(s)&&s.replace(/[–—~至]/g,'-').includes(p.start+'-'+p.end);
}
function radioSelected(v){
  const label=pick(labels[v]);if(!label)return false;
  const wrapper=label.closest('label,[role=radio],.van-radio,.el-radio,.weui-cell')||label.parentElement;
  if(!wrapper)return false;
  if(selected(label)||wrapper.matches('[aria-checked=true],.is-checked,.checked,.selected'))return true;
  if(wrapper.querySelectorAll('input[type=radio]').length===1&&wrapper.querySelector('input:checked'))return true;
  if(!wrapper.contains(pick(labels[v==='yes'?'no':'yes']))){
    if(wrapper.querySelector('.van-radio__icon--checked,.is-checked,[aria-checked=true]'))return true;
    return [...wrapper.querySelectorAll('i,svg,span,div')].some(e=>visible(e)&&selected(e));
  }
  return false;
}
function memberList(){
  const label=memberLabel();
  let block=label,largest=label;
  for(let i=0;block&&i<6;i++,block=block.parentElement){
    if(block.contains(pick(labels.topic)))break;
    if(block.contains(addButton()))return block;
    if(block.contains(finalButton()))break;
    largest=block;
  }
  return largest;
}
function memberText(){
  const node=check(memberList(),'Member list unavailable.');
  return text(node).replace(/(?:participatingmembers|参与成员|参与人员|参加成员|参与人)/g,'')
    .replace(/[(]可添加\d+[-–~至]\d+人[)]/g,'').replace(/^(?:add|添加)/,'');
}
async function formStep(p){
  await wait(formPage,'Participant fields not recognized. Check the booking tab.');
  check(summaryMatches(p),'The room, building, date or times did not match.');
  check(location.protocol==='https:','The participant form is HTTP. A secure HTTPS form is needed.');
  if(p.preview){
    await request(p,'stop',{why:'Test reached the participant form for 南-'+p.room+' · '+p.visit+' · '+p.start+'–'+p.end+'. No members added or booking submitted.',mark:'TEST'});
    return null;
  }
  const t=await request(p,'form');
  check(validateForm(t)===p.people,'Participant setup expired.');
  const live=async()=>{
    const current=await chrome.runtime.sendMessage({type:'poll'});
    return check(current?.id===p.id&&current.state==='form'&&formPage()&&summaryMatches(p),'Booking changed or cancelled.');
  };
  check(!memberText()&&!formFields().member.value,'A member is already present. Check the form.');
  let previous='';
  for(const id of t.ids){
    await live();
    const f=formFields().member;
    f.focus();setValue(f,id);await sleep(100);
    const add=addButton();
    check(formFields().member.value===id&&enabled(add),'Member entry unavailable.');
    add.click();
    await wait(()=>{
      const now=memberText();
      return ready()&&formFields()?.member.value===''&&now.length>previous.length&&(!previous||now.includes(previous))&&
        !/失败|错误|不存在|无效|重复|invalid|alreadyadded|notfound|failed/.test(now);
    },'Member addition unverified. Check the form.',5000);
    previous=memberText();
  }
  await live();
  const keys=['topic','content','phone'];
  for(const key of keys){
    const f=formFields()[key];f.focus();setValue(f,t[key]);await sleep(90);
  }
  const visibility=()=>radioSelected(t.public)&&!radioSelected(t.public==='yes'?'no':'yes');
  if(!visibility()){
    const option=pick(labels[t.public]);
    check(enabled(option),'Missing Public option.');option.click();await sleep(180);
  }
  await live();
  const c=finalButton();
  function verify(){
    const f=formFields();
    return ready()&&formPage()&&summaryMatches(p)&&c===finalButton()&&visibility()&&
      f.member.value===''&&memberText()===previous&&keys.every(k=>f[k].value===t[k]&&f[k].validity.valid)&&
      !seen('[aria-invalid=true],.is-error,.van-field__error-message').length&&!conflict();
  }
  check(verify(),'Participant list, application details or Public setting unverified. No final click.');
  return advance(p,c,{},verify);
}

async function checkResult(p){
  const success=await wait(()=>/预约成功|预订成功|reservationsuccessful|bookingsuccessful|bookedsuccessfully/.test(currentText()),
    'Submission unverified. Check 我的预约 before retrying.',12000);
  if(success)await request(p,'stop',{why:'Site reported success · 南-'+p.room+' · '+p.visit+' · '+p.start+'–'+p.end+'. Verify 我的预约.',mark:'OK'});
}
chrome.runtime.onMessage.addListener((message,sender,reply)=>{
  if(message.type==='region')reply(!!(region()||seminarTile()));
  return false;
});
(async()=>{
  let p=await chrome.runtime.sendMessage({type:'poll'});
  if(!p?.id)return;
  try{
    while(p){
      if(p.state==='region')p=await regionStep(p);
      else if(p.state==='slider')p=await roomStep(p);
      else if(p.state==='form')p=await formStep(p);
      else if(p.state==='sent'){await checkResult(p);break;}
      else break;
    }
  }catch(e){
    if(p)await request(p,'stop',{why:p.state==='sent'?'Submission unverified. Check 我的预约.':(p.preview?'Preview':'Booking')+' · '+p.state+' · '+p.visit+'\n'+e.message.slice(0,240)});
  }
})();
