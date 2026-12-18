'use strict';
const DAY=86400000, OFFSET=8*3600000;
const ROOMS=[[1,6],[2,5],[9,5],[8,8],[7,8]];
const bjDate=t=>new Date(t+OFFSET).toISOString().slice(0,10);
function calendar(now,preview=false){
  const next=(Math.floor((now+OFFSET)/DAY)+1)*DAY-OFFSET;
  return {at:preview?now:next,visit:bjDate(preview?next:next+DAY)};
}
function minutes(s){
  if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(s))throw Error('Use 24-hour HH:MM times.');
  return Number(s.slice(0,2))*60+Number(s.slice(3));
}
function makePlan(params,now,preview=false){
  const {start,end,people}=params;
  const duration=minutes(end)-minutes(start);
  if(duration<60||duration>240)throw Error('Choose a session of 1–4 hours within one day.');
  if(!Number.isInteger(people)||people<1||people>8)throw Error('Enter the group size, from 1 to 8. Check the site minimum.');
  const rooms=ROOMS.filter(([,c])=>c>=people).map(([n])=>n);
  return {...calendar(now,preview),start,end,people,rooms,preview};
}
function bookingOrigins(){
  return browser.runtime.getManifest().host_permissions;
}
function bookingURL(url){
  const u=new URL(url);
  if(!['http:','https:'].includes(u.protocol)||u.port||u.username||u.password||!bookingOrigins().includes(u.origin+'/*')||
      /^[/]api[/]cas(?:[/]|$)/i.test(u.pathname))
    throw Error('Finish signing in and open Region selection on the BIT booking site.');
  return u;
}
function cleanURL(url){
  const u=bookingURL(url);
  const hash=u.hash.split('?')[0];
  u.search='';u.hash=/^#\/?[a-zA-Z0-9_/-]{1,120}$/.test(hash)?hash:'';
  if(/;|token|ticket|sessionid|oauth|login|[0-9a-z_-]{40}/i.test(u.pathname+u.hash))
    throw Error('Open the room selection page after completing sign-in.');
  return u.href;
}
function validateForm(form){
  const ids=form?.ids;
  if(!Array.isArray(ids)||ids.length<2||ids.length>7||new Set(ids.map(v=>v.toUpperCase())).size!==ids.length||
      ids.some(v=>!v||/\s/.test(v)))throw Error('Enter 2–7 distinct member IDs. Exclude your own ID.');
  if(!form.topic?.trim()||!form.content?.trim()||!form.phone?.trim())throw Error('Fill in the topic, application content and phone.');
  if(!['yes','no'].includes(form.public))throw Error('Choose Public Yes or No.');
  return ids.length+1;
}
