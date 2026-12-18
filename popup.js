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
  const {job,entry,settings,last}=await browser.storage.local.get(['job','entry','settings','last']);
  if(initial){
    const {template}=await browser.storage.session.get('template');
    if(template)for(const k of keys)$(k).value=k==='ids'?template.ids.join('\n'):template[k];
    if(settings)for(const k of ['start','end'])$(k).value=settings[k];
    $('setup').open=!entry;$('participant').open=false;
  }
  locked=!!job;
  const plan=job||calendar(Date.now());
  displayDate=plan.visit;
  $('release').textContent=bjDate(plan.at)+(plan.preview?' · test':' · 00:00');
  $('visit').textContent=plan.visit;
  $('preview').textContent='Test '+calendar(Date.now(),true).visit+' without submitting';
  draw();$('site').textContent=entry||'No reservation page saved.';
  for(const name of ['arm','preview','start','end','save','forget',...keys])$(name).disabled=locked;
  $('cancel').hidden=!job||job.state==='sent';
  say(last||'');
}
for(const key of keys)$(key).oninput=()=>{
  if(locked)return;
  draw();browser.storage.session.set({template:form()}).catch(()=>say('Unable to store participant data for this session.'));
};
$('forget').onclick=async()=>{
  if((await browser.storage.local.get('job')).job)return;
  for(const k of keys)$(k).value='';
  await browser.storage.session.remove(['template','activeForm']);draw();say('Participant data cleared.');
};
$('save').onclick=async()=>{
  try{
    const granted=await browser.permissions.request({origins:bookingOrigins()});
    if(!granted)throw Error('Firefox needs access to the BIT booking site to read the booking form.');
    const [tab]=await browser.tabs.query({currentWindow:true,active:true});
    if(!tab?.url)throw Error('Open the BIT reservation page after signing in first.');
    const entry=cleanURL(tab.url);
    const valid=await browser.tabs.sendMessage(tab.id,{type:'region'}).catch(()=>false);
    if(valid!==true)throw Error('Open the booking home page or Region selection. Reload it after installing the extension.');
    await browser.storage.local.set({entry,last:'Page saved. Test before arming.'});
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
        await browser.storage.session.set({template:data});
      }else params.people=Math.max(3,params.people);
    }
    const r=await browser.runtime.sendMessage({type,params,displayDate});
    if(!r?.ok)throw Error(r?.error||'Could not schedule.');
    await load();
  }catch(e){say(e.message);}
}
$('statusTab').onclick=()=>browser.tabs.create({url:browser.runtime.getURL('status.html')});
$('settings').onsubmit=e=>{e.preventDefault();send('arm');};
$('preview').onclick=()=>send('preview');$('cancel').onclick=()=>send('cancel');
browser.storage.onChanged.addListener((changes,area)=>{if(area==='local'&&(changes.job||changes.last||changes.entry))load();});
load(true).catch(e=>say(e.message));
