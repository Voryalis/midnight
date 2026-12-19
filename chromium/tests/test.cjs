'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
for(const f of ['plan.js','site.js','popup.js','background.js'])new vm.Script(read(f));
for(const file of ['popup.html','status.html']){
  for(const [,asset] of read(file).matchAll(/(?:src|href)="([^"]+)"/g))if(!asset.startsWith('https:'))assert(read(asset).length);
}
const manifest=JSON.parse(read('manifest.json'));
assert(!manifest.permissions.includes('cookies'));
assert.equal(manifest.background.service_worker,'background.js');
assert.deepEqual(manifest.content_scripts[0].matches,manifest.host_permissions);
assert.equal(manifest.options_page,'popup.html');
const date=Date.parse;
const common=read('plan.js');
const {calendar,makePlan,cleanURL,validateForm}=vm.runInNewContext(common+';({calendar,makePlan,cleanURL,validateForm})',{URL,chrome:{runtime:{getManifest:()=>manifest}}});
const valid={ids:['a','b'],public:'no',topic:'t',content:'c',phone:'p'};
assert.equal(validateForm(valid),3);
for(const diff of [{ids:['a']},{ids:['a','A']},{ids:Array.from('abcdefgh')},{public:''},{phone:''}]){
  assert.throws(()=>validateForm({...valid,...diff}));
}
const params={start:'09:00',end:'13:00',people:5};
for(const [dateStart,release,visit] of [
 ['2026-12-01T04:30:00Z','2026-12-01T16:00:00Z','2026-12-03'],
 ['2026-12-18T15:59:59Z','2026-12-18T16:00:00Z','2026-12-20'],
 ['2026-12-18T16:00:00Z','2026-12-19T16:00:00Z','2026-12-21'],
 ['2026-12-30T06:00:00Z','2026-12-30T16:00:00Z','2027-01-01'],
 ['2028-02-27T13:40:00Z','2028-02-27T16:00:00Z','2028-02-29'],
 ['2028-02-28T13:40:00Z','2028-02-28T16:00:00Z','2028-03-01']
]){
  const p=makePlan(params,date(dateStart));assert.equal(p.at,date(release));assert.equal(p.visit,visit);
}
assert.equal(calendar(date('2026-12-01T04:30Z'),true).visit,'2026-12-02');
for(const diff of [{end:'13:01'},{end:'09:59'},{start:'20:00',end:'02:00'},{start:'9:00'},{people:0},{people:9}]){
  assert.throws(()=>makePlan({...params,...diff},Date.now()));
}
assert.deepEqual([...makePlan({...params,people:6},Date.now()).rooms],[1,8,7]);
assert.deepEqual([...makePlan({...params,people:7},Date.now()).rooms],[8,7]);
assert.equal(cleanURL('https://seat.lib.bit.edu.cn/path?ticket=xyz#/room?code=abc'),'https://seat.lib.bit.edu.cn/path#/room');
assert.equal(cleanURL('https://seatlib.bit.edu.cn/h5/index.html#/home'),'https://seatlib.bit.edu.cn/h5/index.html#/home');
assert.equal(cleanURL('https://seatlib.bit.edu.cn/?ticket=DUMMY#/rooms?token=DUMMY'),'https://seatlib.bit.edu.cn/#/rooms');
assert.deepEqual(manifest.host_permissions,['https://seatlib.bit.edu.cn/*','https://seat.lib.bit.edu.cn/*','http://seat.lib.bit.edu.cn/*']);
for(const url of ['https://seat.lib.bit.edu.cn.example.org/','https://seatlib.bit.edu.cn.example.org/',
 'https://sso.bit.edu.cn/cas/login','https://seatlib.bit.edu.cn/api/cas/cas?ticket=DUMMY',
 'blob:https://seatlib.bit.edu.cn/path','http://seatlib.bit.edu.cn/','https://seatlib.bit.edu.cn:1234/','https://name@seatlib.bit.edu.cn/']){
  assert.throws(()=>cleanURL(url));
}
console.log('PASS Beijing calendar, exact midnight, leap day, duration, capacity and URL checks');
const storage=initial=>({data:initial,async get(keys){return structuredClone(this.data)},async set(add){Object.assign(this.data,structuredClone(add))},async remove(key){for(const k of [].concat(key))delete this.data[k]}});
function simulation(test,prior){
  let time=date('2026-12-01T03:00:00Z'),opened=0,alarm,onstartup,onMessage;
  const entry=test==='legacy'?'https://seat.lib.bit.edu.cn/region':'https://seatlib.bit.edu.cn/region';
  const sender={tab:{id:123},frameId:0,url:entry};
  const popup={url:'chrome-extension://test/popup.html'};
  const local=storage({entry}), session=storage({template:{ids:['DUMMY_A','DUMMY_B','DUMMY_C','DUMMY_D'],topic:'DUMMY topic',content:'DUMMY content',phone:'DUMMY phone',public:'no'}});
  if(prior){Object.assign(local.data,prior.local.data);Object.assign(session.data,prior.session.data);}
  const alarms=prior?.alarms||{},chrome={
    storage:{local,session},permissions:{async contains({origins}){assert.equal(origins[0],new URL(entry).origin+'/*');return test!=='denied'}},action:{onClicked:{addListener(){}},setBadgeText(){},setBadgeBackgroundColor(){}},
    tabs:{onRemoved:{addListener(){}},async create(){opened++;return{id:123}},async update(){}},
    alarms:{onAlarm:{addListener(f){alarm=f}},create(n,v){if(test!=='lost')alarms[n]=v.when},get(n){return alarms[n]?{scheduledTime:alarms[n]}:undefined},clear(n){delete alarms[n]}},
    runtime:{getManifest:()=>manifest,getURL:n=>'chrome-extension://test/'+n,onInstalled:{addListener(){}},onStartup:{addListener(f){onstartup=f}},onMessage:{addListener(f){onMessage=f}}}
  };
  class Clock extends Date{static now(){return time}}
  const env={URL,Date:Clock,crypto:require('node:crypto'),chrome,setTimeout:(fn,ms)=>{time+=ms;fn()}};
  vm.createContext(env);
  env.importScripts=file=>vm.runInContext(read(file),env,{filename:file});
  env.importScripts(manifest.background.service_worker);
  const post=(msg,from=sender)=>new Promise(resolve=>assert.equal(onMessage(msg,from,resolve),true));
  return {local,session,post,popup,env,alarms,alarm,onstartup,opened:()=>opened,advance:n=>time+=n};
}
async function popupCheck(){
  const sim=simulation(), ids=new Map([...read('popup.html').matchAll(/ id="([^"]+)"/g)].map(([,id])=>[id,{value:'',reportValidity:()=>true}]));
  const el=k=>ids.get(k);
  let granted=false,openedStatus=false;
  const chrome={alarms:sim.env.chrome.alarms,storage:{local:sim.local,session:sim.session,onChanged:{addListener(){}}},
    permissions:{async request({origins}){assert.deepEqual([...origins],manifest.host_permissions);return granted}},
    tabs:{async create({url}){openedStatus=url==='chrome-extension://test/status.html'},async query(){return [{id:15,url:sim.local.data.entry+'?ticket=DUMMY'}]},async sendMessage(id,m){return id===15&&m.type==='region'}},
    runtime:{getURL:n=>'chrome-extension://test/'+n,getManifest:()=>manifest,sendMessage:m=>sim.post(m,sim.popup)}};
  vm.runInNewContext(common+'\n'+read('popup.js'),{chrome,document:{getElementById:el},Date:sim.env.Date,URL});
  await new Promise(resolve=>setImmediate(resolve));
  await el('statusTab').onclick();assert(openedStatus);
  assert.match(el('preview').textContent,/2026-12-02/);
  await el('save').onclick();assert.match(el('message').textContent,/needs access/);
  granted=true;await el('save').onclick();assert.equal(sim.local.data.entry,'https://seatlib.bit.edu.cn/region');
  assert.equal(el('visit').textContent,'2026-12-03');
  el('start').value='09:00';el('end').value='13:00';
  await el('arm').onclick();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(sim.local.data.job.visit,'2026-12-03');assert.equal(el('arm').disabled,true);
  assert.match(el('state').textContent,/alarm verified/);
  delete sim.alarms.midnight;
  await el('cancel').onclick();assert.equal(sim.local.data.job,null);
  const statusFields={events:{},probeResult:{},message:{},copied:{},copy:{}};
  const status={chrome,document:{getElementById:key=>statusFields[key]},navigator:{clipboard:{writeText:async s=>{assert.equal(s,sim.local.data.last)}}}};
  vm.runInNewContext(read('status.js'),status);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(statusFields.message.textContent,sim.local.data.last);
  await statusFields.copy.onclick();assert.equal(statusFields.copied.textContent,'Copied.');
  await el('forget').onclick();assert.equal(sim.session.data.template,undefined);
  assert(!JSON.stringify(sim.local.data).includes('DUMMY'));
  console.log('PASS Chromium popup, permission, scheduling, cancellation and clearing session data');
}
async function workflow(name,disabled,want,preview=false){
  const sim=simulation(name), {env,post,local,popup,session}=sim;
  if(name==='missing')session.data.template=null;
  const arm={type:preview?'preview':'arm',params,displayDate:'2026-12-03'};
  const r=await post(arm,popup);
  if(['missing','denied'].includes(name)){assert(!r.ok);assert.equal(sim.opened(),0);return;}
  assert(r.ok);
  if(!preview){
    assert.equal(sim.opened(),0);
    assert.equal(sim.alarms.midnight,date('2026-12-01T16:00Z'));
    assert.equal((await post(arm,popup)).ok,false);
    if(name==='cancel')await post({type:'cancel'},popup);
    if(name==='restart')await sim.onstartup();
    sim.advance(13*3600000+(name==='late'?70000:0));
    await Promise.all([sim.alarm({name:'midnight'}),sim.alarm({name:'wake'})]);
    if(['cancel','restart','late'].includes(name)){assert.equal(sim.opened(),0);return;}
  }
  assert.equal(sim.opened(),1);
  for(const url of ['https://sso.bit.edu.cn/cas/login','https://seatlib.bit.edu.cn/api/cas/cas','https://seatlib.bit.edu.cn.example.org/']){
    assert.equal(await post({type:'poll'},{tab:{id:123},frameId:0,url}),null);
  }
  let page=0,chosen=1,selectedDate=false,bookings=[],stepClicks=0;
  let start=480,end=600;
  const stamp=preview?'12-02':'12-03';
  const format=m=>String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
  const mk=(label,select=()=>false,click=()=>{},off=false)=>({
    innerText:label,isConnected:true,getClientRects:()=>[1],matches:q=>q.startsWith('[aria-selected')&&select(),
    closest:q=>q.startsWith(':disabled')&&off?{}:null,contains:()=>false,click
  });
  const units=[[1,6],[2,5],[9,5],[8,8],[7,8]].map(([n,c])=>mk('南-'+n+'('+c+'人间)',()=>chosen===n,()=>chosen=n,disabled.includes(n)));
  const relative=name==='after'?'After tomorrow':name==='cn'?'后天':name==='today'?'Today':'Tomorrow';
  const dateEl=mk((name==='date'?'12-04':stamp)+' '+relative,()=>selectedDate,()=>{if(name!=='unselected')selectedDate=true});
  const otherDay=mk('12-01 Tomorrow',()=>!selectedDate,()=>{throw Error('Selected wrong date')});
  const dates=name==='ambiguous'?[dateEl,mk(stamp+' After tomorrow')]:[otherDay,dateEl];
  const confirm=mk('Confirm',undefined,()=>{stepClicks++;page++});
  const region=[mk('徐特立馆',()=>true),mk('一层',()=>true),...dates,...units,confirm];
  let reads=0;
  const slider=[...dates,...units,confirm];
  if(name==='hidden'){
    const copy=mk('南-1(6人间)',()=>true);
    copy.parentElement={matches:q=>q.includes('aria-hidden')};
    slider.push(copy);
  }
  if(name==='duplicate')slider.push(mk('南-1(6人间)'));
  if(name==='capacity')slider.splice(2,1,mk('南-1(5人间)'),mk('南-10(6人间)'));
  if(name==='delayed')slider.splice(2,1,mk('南‑1（6人间）',()=>true));
  class Input{
    constructor(index){this.index=index;Object.assign(this,mk(''),{type:index===2?'text':'range',name:index===2?'participant':'time',tagName:'INPUT',
      validity:{valid:true},step:'15',getAttribute:()=>null,focus(){},blur(){},dispatchEvent(){},matches:q=>q==='input[type=range]'&&index!==2,getBoundingClientRect:()=>({left:index*100,width:10,top:0,height:10})});}
    set value(v){if(this.index===2)this.v=v;else if(!this.index)start=Number(v);else end=Number(v);}
    get value(){return this.index===2?this.v:String(this.index?end:start)}
  }
  const inputs=[new Input(0),new Input(1)],attendee=new Input(2),topic=new Input(2),phone=new Input(2),content=new Input(2);
  attendee.placeholder='请输入成员学工号';attendee.value='';content.tagName='TEXTAREA';content.type='textarea';
  const fields=[attendee,topic,content,phone],added=[];
  const fieldLabel=(label,input)=>{const l=mk(label);l.parentElement={contains:n=>n===input};return l;};
  let visibility='yes';
  const radio=v=>{
    const l=mk(v,()=>visibility===v,()=>{if(name!=='public')visibility=v});
    l.parentElement={children:[1,2],matches:()=>false,querySelectorAll:()=>[],contains:()=>true};return l;
  };
  const submit=mk('Appointment now',undefined,()=>{
    assert.deepEqual(added,['DUMMY_A','DUMMY_B','DUMMY_C','DUMMY_D']);
    assert.equal(topic.value,'DUMMY topic');assert.equal(content.value,'DUMMY content');
    assert.equal(phone.value,'DUMMY phone');assert.equal(visibility,'no');bookings.push(chosen);page=3;});
  const add=mk('Add',undefined,()=>{if(name!=='badmember'){added.push(attendee.value);attendee.value='';}});
  const member=mk('Participating members (可添加2-7人)');
  member.parentElement={contains:n=>n===add,get innerText(){return 'Add Participating members (可添加2-7人) '+added.join(' ')}};
  const form=[member,add,fieldLabel(name==='changed'?'Other':'Topic',topic),fieldLabel('Application content',content),
    fieldLabel('Phone',phone),radio('yes'),radio('no'),submit];
  const document={body:{get innerText(){return [
      'Region selection 徐特立馆 一层',
      'Seminar room appointments Start time: ['+format(start)+'] ENDTIME: ['+format(end)+'] '+(name==='conflict'&&chosen===1?'This time slot is unavailable':''),
      'Appointment time 2026-'+stamp+' 09:00–'+(name==='wrongsummary'?'14:00':'13:00')+' Book a room 徐特立馆-一层-南-'+chosen+'(5人间) Participating members','预约成功'][page]}},
      querySelectorAll(q){
        if(page===1&&q.startsWith('button,')&&name==='delayed'&&++reads<5)return dates;
        if(q.startsWith('button,'))return [region,slider,form,[]][page];
        if(q==='input[type=range]'&&page===1)return inputs;
        if(q==='input,textarea'&&page===2)return fields;
        return [];
      }};
  const context={...env,chrome:{runtime:{onMessage:{addListener(){}},sendMessage:msg=>post(msg)}},location:{protocol:'https:'},document,
    getComputedStyle:()=>({visibility:'visible',opacity:'1',backgroundColor:'white',pointerEvents:'auto'}),HTMLInputElement:Input,HTMLTextAreaElement:class{},HTMLSelectElement:class{},Event:class{}};
  await vm.runInNewContext(common+'\n'+read('site.js'),context);
  assert.deepEqual(bookings,want?[want]:[],name+' '+local.data.last);
  if(name==='duplicate'||name==='capacity'){
    assert.equal(stepClicks,1);
    assert.match(local.data.last,name==='duplicate'?/2 matching controls/:/no matching control/);
  }else if(preview){assert.equal(stepClicks,2);assert.equal(added.length,0);assert.match(local.data.last,/Test reached/);}
  if(name==='unselected')assert.match(local.data.last,/region.*date.*selected/is);
  if(['date','ambiguous','unselected'].includes(name))assert.equal(stepClicks,0);
  if(want)assert.match(local.data.last,/success/);
  assert(!JSON.stringify(local.data).includes('DUMMY'));
  assert.equal(local.data.job,null);
  console.log('PASS',name,bookings,local.data.last);
}
(async()=>{
  await popupCheck();
  const t=simulation();
  assert((await t.post({type:'probe'},t.popup)).ok);
  t.advance(45000);
  await Promise.all([t.alarm({name:'probe'}),t.alarm({name:'probe'})]);
  assert.equal(t.opened(),1);assert.match(t.local.data.probeResult,/passed/);
  assert(!t.local.data.job);
  const lost=simulation('lost');
  assert.equal((await lost.post({type:'arm',params,displayDate:'2026-12-03'},lost.popup)).ok,false);
  assert.equal(lost.local.data.job,null);
  assert.match(lost.local.data.last,/failed/);
  console.log('PASS alarm probe, duplicate suppression and missing alarm');

  const first=simulation();
  assert((await first.post({type:'arm',params,displayDate:'2026-12-03'},first.popup)).ok);
  const fresh=simulation('fresh',first);
  fresh.advance(13*3600000);
  await Promise.all([fresh.alarm({name:'midnight'}),fresh.alarm({name:'wake'})]);
  assert.equal(fresh.opened(),1);assert.equal(fresh.local.data.job.state,'region');
  assert.match(fresh.local.data.events.join(' '),/Midnight alarm verified/);
  console.log('PASS cold worker with stored schedule');
  const keys=[1,2,9,8,7];
  for(let i=0;i<=keys.length;i++)await workflow('fallback '+i,keys.slice(0,i),keys[i]);
  for(const name of ['delayed','hidden','duplicate','capacity'])await workflow(name,[],null,true);
  await workflow('after',[],null,true);
  await workflow('cn',[],1);
  await workflow('today',[],1);
  await workflow('legacy',[],1);
  await workflow('test',[],null,true);
  await workflow('conflict',[],2);
  for(const name of ['denied','missing','cancel','restart','late','date','unselected','ambiguous','changed','wrongsummary','public','badmember'])await workflow(name,[],null);
  console.log('PASS all simulated cases');
})().catch(err=>{console.error(err);process.exitCode=1;});
