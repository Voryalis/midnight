'use strict';
const store=browser.storage.local, session=browser.storage.session;
const state=()=>store.get(['job','entry']);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let chain=Promise.resolve();
function serial(fn){const next=chain.then(fn);chain=next.catch(()=>{});return next;}
async function badge(text){
  await browser.action.setBadgeText({text});
  await browser.action.setBadgeBackgroundColor({color:text==='!'?'#a84422':'#126452'});
}
async function finish(last,mark='!'){
  await store.set({job:null,last});
  await Promise.all(['midnight','wake','expire'].map(n=>browser.alarms.clear(n)));
  await session.remove('activeForm');
  await badge(mark);
}
async function update(job,last){await store.set({job,last});}
async function openDue(id){
  const {job,entry}=await state();
  if(!job||job.id!==id||job.state!=='waiting'||Date.now()<job.at)return;
  if(Date.now()>job.at+60000)return finish('Missed midnight by more than a minute. No new attempt.');
  try{
    const tab=await browser.tabs.create({url:browser.runtime.getURL('opening.html'),active:true});
    job.state='region';job.tab=tab.id;job.until=Date.now()+100000;
    await update(job,'Opening Region selection for '+job.visit+'…');
    await browser.alarms.create('expire',{when:job.until});
    await badge('…');
    await browser.tabs.update(tab.id,{url:cleanURL(entry)});
  }catch{await finish('Cannot open the saved page. Check setup.');}
}
async function schedule(m){
  const {job,entry}=await state();
  if(job)throw Error('An attempt is already active.');
  if(!entry)throw Error('Save the Region selection page first.');
  const saved=bookingURL(entry);
  if(!await browser.permissions.contains({origins:[saved.protocol+'//'+saved.hostname+'/*']}))
    throw Error('Allow access to the saved BIT site in Firefox, then reload Region selection.');
  const p=makePlan(m.params,Date.now(),m.type==='preview');
  if(!p.preview&&p.visit!==m.displayDate)throw Error('The date changed. Reopen this panel.');
  if(!p.preview){
    const {template}=await session.get('template');
    if(validateForm(template)!==p.people)throw Error('Save a participant form for this group size before arming.');
    await session.set({activeForm:template});
  }
  p.id=crypto.randomUUID();p.state='waiting';
  try{
    await store.set({job:p,settings:{start:p.start,end:p.end,people:p.people},last:p.preview?'Starting tomorrow’s test…':'Armed for '+p.visit+' · '+p.start+'–'+p.end+' Beijing time.'});
    await badge('ON');
    if(p.preview){await openDue(p.id);return;}
    await browser.alarms.create('midnight',{when:p.at});
    if(p.at-Date.now()>12000)await browser.alarms.create('wake',{when:p.at-10000});
    else countdown(p);
  }catch(e){await finish('Setup failed. No active schedule.');throw e;}
}
async function countdown(p){
  while(Date.now()<p.at&&p.at-Date.now()<=15000)await sleep(Math.min(500,p.at-Date.now()));
  await serial(()=>openDue(p.id));
}
browser.alarms.onAlarm.addListener(a=>serial(async()=>{
  const {job}=await state();
  if(!job)return;
  if(a.name==='expire'&&job.until&&Date.now()>=job.until){
    await finish(job.state==='sent'?'Submission unverified. Check 我的预约 before retrying.':'Timed out. Check login, the saved page and the current form.');return;
  }
  if(job.state!=='waiting'||!['midnight','wake'].includes(a.name))return;
  if(Date.now()>=job.at)await openDue(job.id);
  else if(job.at-Date.now()<=15000)countdown(job);
}));
function resetAfterRestart(){
  return serial(async()=>{
    if((await state()).job)await finish('Firefox or the add-on restarted. Check 我的预约 and arm again if needed.');
    await session.remove(['template','activeForm']);
  });
}
browser.runtime.onStartup.addListener(resetAfterRestart);
browser.runtime.onInstalled.addListener(resetAfterRestart);
browser.tabs.onRemoved.addListener(id=>serial(async()=>{
  const {job}=await state();if(job?.tab===id)await finish('Booking tab closed. Check 我的预约 before retrying.');
}));
async function handle(m,sender){
  if(sender.url===browser.runtime.getURL('popup.html')){
    if(m.type==='cancel'){
      const {job}=await state();
      if(job&&job.state!=='sent')await finish('Cancelled.','');
    }else if(['preview','arm'].includes(m.type))await schedule(m);
    return {ok:true};
  }
  const {job}=await state();
  if(!job||!sender.tab||sender.tab.id!==job.tab||sender.frameId!==0)return null;
  try { bookingURL(sender.url); } catch { return null; }
  if(m.type==='poll')return Date.now()<=job.until?job:null;
  if(job.id!==m.id||job.state!==m.state||Date.now()>job.until)return null;
  if(m.type==='stop'){await finish(m.why,m.mark||'!');return true;}
  if(m.type==='form'&&job.state==='form'&&!job.preview&&sender.url.startsWith('https://')){
    return (await session.get('activeForm')).activeForm;
  }
  if(m.type==='advance'){
    const next={region:'slider',slider:'form',form:'sent'}[job.state];
    if(!next||(job.preview&&next==='sent'))return null;
    if(next==='form'){
      if(!job.rooms.includes(m.room))return null;
      job.room=m.room;
    }
    if(next==='sent'&&!sender.url.startsWith('https://'))return null;
    job.state=next;
    await update(job,({slider:'Checking the date, rooms and time slider…',form:'Checking participant fields for 南-'+job.room+'…',sent:'Final click authorized once. Check 我的预约 for the result.'})[next]);
    return job;
  }
  return null;
}
browser.runtime.onMessage.addListener((message,sender)=>
  serial(()=>handle(message,sender)).catch(e=>({ok:false,error:e.message})));
