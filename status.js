'use strict';
const byId=id=>document.getElementById(id);
async function render(){
  const {last}=await browser.storage.local.get('last');
  byId('message').textContent=last||'No saved result yet. Run a preview from the extension.';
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
browser.storage.onChanged.addListener((changes,area)=>{if(area==='local'&&changes.last)render();});
render();
