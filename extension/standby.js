'use strict';
const statusText = document.getElementById('status');
let timeout;
chrome.runtime.sendMessage({ type: 'standby' }).then((job) => {
  if (!job?.at) return;
  statusText.textContent = 'Waiting for midnight in Beijing. Keep this tab open.';
  const check = () => {
    if (Date.now() < job.at) timeout = setTimeout(check, job.at - Date.now());
    else chrome.runtime.sendMessage({ type: 'timer', id: job.id });
  };
  check();
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.job && !changes.job.newValue) {
    clearTimeout(timeout);
    statusText.textContent = 'This attempt has ended. You can close this tab.';
  }
});
