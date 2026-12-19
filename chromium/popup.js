'use strict';
const $=id=>document.getElementById(id);
const say=s=>$('message').textContent=s;
let displayDate,locked=false;
const keys=['ids','topic','content','phone','public'];
function form(){
  const data=Object.fromEntries(keys.map(k=>[k,$(k).value.trim()]));
  data.ids=data.ids.split(/[\s,，;；]+/).filter(Boolean);
  return data;
}
function draw(){
  const party=form().ids.length+1;
  $('people').value=party>=3?party:'';
  $('rooms').textContent=ROOMS.filter(([,c])=>c>=party).map(([n])=>'南-'+n).join(' → ')||'No rooms fit.';
  $('formTitle').textContent='Participants and application · '+(party-1)+' IDs';
}
async function load(initial=false){
  const {job,entry,settings,last}=await chrome.storage.local.get(['job','entry','settings','last']);
  if(initial){
    const {template}=await chrome.storage.session.get('template');
    if(template)for(const k of keys)$(k).value=k==='ids'?template.ids.join('\n'):template[k];
    if(settings)for(const k of ['start','end'])$(k).value=settings[k];
    $('setup').open=!entry;$('participant').open=false;
  }
  locked=!!job;
  const plan=job||calendar(Date.now());
  displayDate=plan.visit;
  const zone=Intl.DateTimeFormat().resolvedOptions().timeZone;
  $("zone").textContent="Browser time zone · "+zone+(new Date(plan.at).getTimezoneOffset()===-480?"":" · Different from Beijing. Check BIT’s displayed hours before arming.");
  $('release').textContent=bjDate(plan.at)+(plan.preview?' · test':' · 00:00');
  $('visit').textContent=plan.visit;
  $('preview').textContent='Test '+calendar(Date.now(),true).visit+' without submitting';
  draw();$('site').textContent=entry||'No reservation page saved.';
  for(const name of ['arm','preview','start','end','save','forget',...keys])$(name).disabled=locked;
  $('cancel').hidden=!job||job.state==='sent';
  const {probeResult,probeAt}=await chrome.storage.local.get(['probeResult','probeAt']);
  $('probeResult').textContent=probeResult||'Opens a status tab without contacting BIT.';
  $('probe').disabled=locked||!!(probeAt&&Date.now()<probeAt+15000);
  $('state').textContent=job?(job.state==='waiting'?'Checking alarm…':job.preview?'Preview running':'Attempt running'):'Not armed';
  if(job?.state==='waiting'&&!job.preview){
    const alarm=await chrome.alarms.get('midnight');
    $('state').textContent=alarm&&Math.abs(alarm.scheduledTime-job.at)<=1000?'Armed · alarm verified':'Alarm missing · cancel and re-arm';
  }
  say(last||'');
}
for(const key of keys)$(key).oninput=()=>{
  if(locked)return;
  draw();chrome.storage.session.set({template:form()}).catch(()=>say('Unable to store participant data for this session.'));
};
$('forget').onclick=async()=>{
  if((await chrome.storage.local.get('job')).job)return;
  for(const k of keys)$(k).value='';
  await chrome.storage.session.remove(['template','activeForm']);draw();say('Participant data cleared.');
};
$('save').onclick=async()=>{
  try{
    const granted=await chrome.permissions.request({origins:bookingOrigins()});
    if(!granted)throw Error('Chromium needs access to the BIT booking site to read the booking form.');
    const tabs=await chrome.tabs.query({url:bookingOrigins(),currentWindow:true});
    const matches=[];
    for(const t of tabs){
      if(await chrome.tabs.sendMessage(t.id,{type:'region'}).catch(()=>false))matches.push(t);
    }
    if(matches.length>1)throw Error('Leave just one BIT home or region tab open in this window.');
    const [tab]=matches;
    if(!tab?.url)throw Error('Sign in and refresh the BIT home or Region selection tab in this window.');
    const entry=cleanURL(tab.url);
    if((await chrome.storage.local.get('job')).job)throw Error('Already running.');
    await chrome.storage.local.set({entry,last:'Page saved. Test before arming.'});
    $('setup').open=false;$('participant').open=false;await load();
  }catch(e){say(e.message);}
};
async function send(type){
  try{
    const params={start:$('start').value,end:$('end').value,people:Number($('people').value)};
    if(type!=='cancel'){
      if(!$('settings').reportValidity())return;
      if(type==='arm'){
        const data=form();params.people=validateForm(data);
        await chrome.storage.session.set({template:data});
      }else params.people=Math.max(3,params.people);
    }
    const r=await chrome.runtime.sendMessage({type,params,displayDate});
    if(!r?.ok)throw Error(r?.error||'Could not schedule.');
    await load();
  }catch(e){say(e.message);}
}
$('probe').onclick=async()=>{
  try{
    const r=await chrome.runtime.sendMessage({type:'probe'});
    if(!r?.ok)throw Error(r?.error||'Test could not start.');
    await load();
  }catch(e){say(e.message);}
};
$('statusTab').onclick=()=>chrome.tabs.create({url:chrome.runtime.getURL('status.html')});
$('settings').onsubmit=e=>{e.preventDefault();};
$('arm').onclick=()=>send('arm');
$('preview').onclick=()=>send('preview');$('cancel').onclick=()=>send('cancel');
chrome.storage.onChanged.addListener((changes,area)=>{if(area==='local'&&(changes.job||changes.last||changes.entry||changes.probeResult))load();});
load(true).catch(e=>say(e.message));
