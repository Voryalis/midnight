'use strict';
const byId=id=>document.getElementById(id);
async function render(){
  const {last,events=[],probeResult}=await chrome.storage.local.get(['last','events','probeResult']);
  byId('events').textContent=events.join('\n');
  byId('probeResult').textContent=probeResult||'';
  byId('message').textContent=last||'No booking scheduled.';
  byId('copied').textContent='';
}
byId('copy').onclick=async()=>{
  try{
    await navigator.clipboard.writeText(byId('message').textContent);
    byId('copied').textContent='Copied.';
  }catch{
    const selection=window.getSelection();
    selection.selectAllChildren(byId('message'));
    byId('copied').textContent='Press Ctrl+C to copy the selected text.';
  }
};
chrome.storage.onChanged.addListener((changes,area)=>{if(area==='local'&&(changes.last||changes.probeResult))render();});
render();
