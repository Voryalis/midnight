'use strict';

const core = wasm_bindgen;
let loading;
function loadCore() {
  return (loading ??= core({ module_or_path: chrome.runtime.getURL('core_bg.wasm') }).catch(() => {
    loading = undefined;
    throw Error('Rust module unavailable. Reload the complete Ziye folder.');
  }));
}

const origins = () => chrome.runtime.getManifest().host_permissions;
function bookingURL(raw) {
  const u = new URL(raw);
  if (
    !['http:', 'https:'].includes(u.protocol) ||
    u.port ||
    u.username ||
    u.password ||
    !origins().includes(u.origin + '/*') ||
    /^\/api\/cas(?:\/|$)/i.test(decodeURIComponent(u.pathname))
  ) {
    throw Error('Sign in first and open BIT booking home or Region selection.');
  }
  return u;
}

function cleanURL(raw) {
  const u = bookingURL(raw);
  const route = u.hash.split('?')[0];
  u.search = '';
  u.hash = /^#\/?[a-zA-Z0-9_/-]{1,120}$/.test(route) ? route : '';
  if (
    !/^[/a-zA-Z0-9._-]+$/.test(u.pathname) ||
    /token|ticket|sessionid|oauth|login|[0-9a-z_-]{40}/i.test(u.pathname + u.hash)
  ) {
    throw Error('Save the booking page after sign-in has finished.');
  }
  return u.href;
}
const errorText = (e) => (typeof e === 'string' ? e : e?.message || 'Unknown error').slice(0, 300);
const uncertain = 'Submission unverified. Check 我的预约 before retrying.';
