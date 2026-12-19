'use strict';
importScripts('plan.js');
chrome.action.onClicked.addListener(()=>chrome.runtime.openOptionsPage());
const store=chrome.storage.local, session=chrome.storage.session;
const state=()=>store.get(['job','entry']);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let chain=Promise.resolve();
function serial(fn){const next=chain.then(fn);chain=next.catch(()=>{});return next;}
async function badge(text){
  await chrome.action.setBadgeText({text});
  await chrome.action.setBadgeBackgroundColor({color:text==='!'?'#a84422':'#126452'});
}
async function record(last,changes={}){
  const {events=[]}=await store.get('events');
  const stamp=new Date(Date.now()+OFFSET).toISOString().slice(0,19).replace('T',' ');
  await store.set({...changes,last,events:[stamp+'  '+last,...events].slice(0,24)});
}
async function finish(last,mark='!'){
  await record(last,{job:null});
  await Promise.all(['midnight','wake','expire'].map(n=>chrome.alarms.clear(n)));
  await session.remove('activeForm');
  await badge(mark);
}
async function update(job,last){await record(last,{job});}
async function openDue(id){
  const {job,entry}=await state();
  if(!job||job.id!==id||job.state!=='waiting'||Date.now()<job.at)return;
  if(Date.now()>job.at+60000)return finish('Missed midnight by more than a minute. No new attempt.');
  if(!job.preview&&!(await session.get('activeForm')).activeForm)return finish('Session ended. No booking attempted.');
  try{
    const tab=await chrome.tabs.create({url:chrome.runtime.getURL('opening.html'),active:true});
    job.state='region';job.tab=tab.id;job.until=Date.now()+100000;
    await update(job,'Opening Region selection for '+job.visit+'…');
    await chrome.alarms.create('expire',{when:job.until});
    await badge('…');
    await chrome.tabs.update(tab.id,{url:cleanURL(entry)});
  }catch{await finish('Cannot open the saved page. Check setup.');}
}
async function schedule(m){
  const {job,entry}=await state();
  if(job)throw Error('An attempt is already active.');
  const {probeAt}=await store.get('probeAt');
  if(probeAt){
    if(Date.now()<probeAt+15000&&await chrome.alarms.get('probe'))throw Error('Wait for the alarm test to finish.');
    await chrome.alarms.clear('probe');
    await store.set({probeAt:null,probeResult:'Test did not complete. Check browser alarms.'});
  }
  if(!entry)throw Error('Save the Region selection page first.');
  const saved=bookingURL(entry);
  if(!await chrome.permissions.contains({origins:[saved.protocol+'//'+saved.hostname+'/*']}))
    throw Error('Allow access to the saved BIT site in Chromium, then reload Region selection.');
  const p=makePlan(m.params,Date.now(),m.type==='preview');
  if(!p.preview&&p.visit!==m.displayDate)throw Error('The date changed. Reopen this panel.');
  if(!p.preview){
    const {template}=await session.get('template');
    if(validateForm(template)!==p.people)throw Error('Save a participant form for this group size before arming.');
    await session.set({activeForm:template});
  }
  p.id=crypto.randomUUID();p.state='waiting';
  try{
    await record(p.preview?'Starting preview…':'Registering alarm…',{job:p,settings:{start:p.start,end:p.end,people:p.people}});
    if(p.preview){await openDue(p.id);return;}
    await chrome.alarms.create('midnight',{when:p.at});
    if(p.at-Date.now()>12000)await chrome.alarms.create('wake',{when:p.at-10000});
    const savedAlarm=await chrome.alarms.get('midnight');
    if(!savedAlarm||Math.abs(savedAlarm.scheduledTime-p.at)>1000)throw Error('Alarm was not saved.');
    await record('Armed for '+p.visit+' · '+p.start+'–'+p.end+' Beijing time. Midnight alarm verified.');
    await badge('ON');
    if(p.at-Date.now()<=12000)countdown(p);
  }catch(e){await finish('Setup failed. No active schedule.');throw e;}
}
async function countdown(p){
  while(Date.now()<p.at&&p.at-Date.now()<=15000)await sleep(Math.min(500,p.at-Date.now()));
  await serial(()=>openDue(p.id));
}
chrome.alarms.onAlarm.addListener(a=>serial(async()=>{
  if(a.name==='probe'){
    const {probeAt}=await store.get('probeAt');
    if(!probeAt||Date.now()<probeAt)return;
    await store.set({probeAt:null,probeResult:'Alarm test passed · fired '+Math.round((Date.now()-probeAt)/1000)+' s after target. No booking attempted.'});
    await chrome.tabs.create({url:chrome.runtime.getURL('status.html')});
    return;
  }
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
    if((await state()).job)await finish('Chromium or the add-on restarted. Check 我的预约 and arm again if needed.');
    await session.remove(['template','activeForm']);
    if((await store.get('probeAt')).probeAt){
      await chrome.alarms.clear('probe');
      await store.set({probeAt:null,probeResult:'Test interrupted by restart. Run again.'});
    }
  });
}
chrome.runtime.onStartup.addListener(resetAfterRestart);
chrome.runtime.onInstalled.addListener(resetAfterRestart);
chrome.tabs.onRemoved.addListener(id=>serial(async()=>{
  const {job}=await state();if(job?.tab===id)await finish('Booking tab closed. Check 我的预约 before retrying.');
}));
async function handle(m,sender){
  if(sender.url===chrome.runtime.getURL('popup.html')){
    if(m.type==='probe'){
      if((await state()).job)throw Error('Cancel the active attempt before testing.');
      const probeAt=Date.now()+45000;
      await chrome.alarms.create('probe',{when:probeAt});
      if(!await chrome.alarms.get('probe'))throw Error('Test alarm missing.');
      await store.set({probeAt,probeResult:'Test scheduled. A status tab should open in 45 seconds.'});
      return {ok:true};
    }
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
chrome.runtime.onMessage.addListener((message,sender,reply)=>{
  serial(()=>handle(message,sender)).then(reply,e=>reply({ok:false,error:e.message}));
  return true;
});
