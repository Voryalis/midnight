"""Install the original package, then run a loopback-only copy through preview."""
import json
import shutil
import ssl
import subprocess
import tempfile
import threading
import queue
import urllib.parse
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from selenium import webdriver
from selenium.webdriver.firefox.service import Service
from selenium.webdriver.support.ui import WebDriverWait

ROOT = Path(__file__).resolve().parents[1]
PACKAGE = ['manifest.json','plan.js','background.js','site.js','opening.html','popup.css','popup.js','popup.html','status.html','status.css','status.js']

class Page(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path.startswith('/result?'):
            self.server.outcome.put(urllib.parse.unquote(self.path.split('?',1)[1]))
            self.send_response(204)
            self.end_headers()
            return
        body = (ROOT / 'tests/fixture.html').read_bytes()
        self.send_response(200)
        self.send_header('Content-Type','text/html; charset=utf-8')
        self.end_headers()
        self.wfile.write(body)

def build(path, origin=None, scheduled=False):
    files = {name:(ROOT/name).read_text() for name in PACKAGE}
    if origin:
        # Only the disposable test copy can access the fixture. The production files stay unchanged.
        manifest = json.loads(files['manifest.json'])
        manifest['host_permissions'] = ['https://127.0.0.1/*']
        manifest['content_scripts'][0]['matches'] = manifest['host_permissions']
        manifest['background']['scripts'].append('open-test.js')
        files['manifest.json'] = json.dumps(manifest)
        # Firefox match patterns have no port. Restrict the fixture to this server's actual origin.
        files['plan.js'] = files['plan.js'].replace("u.port||", f"u.origin!=='{origin}'||").replace("u.origin+'/*'", "'https://127.0.0.1/*'")
        if scheduled:
            # Preserve the Beijing target date. Compress only the wait for the mock release.
            files['plan.js'] = files['plan.js'].replace('at:preview?now:next,','at:preview?now:now+4000,')
        route = origin + ('/schedule' if scheduled else '/h5/index.html#/home')
        files['open-test.js'] = """
browser.runtime.onInstalled.addListener(async () => {
  await browser.storage.local.set({entry:'%s',last:'',job:null});
  await browser.tabs.create({url:browser.runtime.getURL('popup.html')});
});
""" % route
        files['popup.html'] = files['popup.html'].replace('</html>', '<script src="exercise.js"></script></html>')
        files['exercise.js'] = """
(async()=>{
  const read=id=>document.getElementById(id);
  const pause=()=>new Promise(resolve=>setTimeout(resolve,100));
  const result=async value=>fetch('%s/result?'+encodeURIComponent(value));
  try{
    for(let i=0;i<60&&!read('site').textContent.includes('127.0.0.1');i++)await pause();
    if(!read('site').textContent.includes('127.0.0.1'))throw Error('Missing fixture URL: '+read('message').textContent);
    read('start').value='09:00'; read('end').value='11:00';
    read('preview').click();
    for(let i=0;i<185;i++){
      await pause();
      const status=read('message').textContent;
      if(status && (status.includes('Test reached')||!read('preview').disabled))return await result(status);
    }
    await result('Timed out: '+read('message').textContent);
  }catch(e){await result('Popup: '+e.message);}
})();
""" % origin
        if scheduled:
            files['exercise.js'] = files['exercise.js'].replace("read('preview').click();", """
    read('ids').value='TEST-A TEST-B';
    read('ids').dispatchEvent(new Event('input'));
    read('topic').value='Sample topic';
    read('content').value='Mock session';
    read('phone').value='00000000000';
    read('public').value='no';
    read('arm').click();
    """)
    with zipfile.ZipFile(path,'w') as archive:
        for name,source in files.items():
            archive.writestr(name,source)

def run(tmp):
    key,cert=tmp/'key.pem',tmp/'cert.pem'
    subprocess.run(['openssl','req','-x509','-newkey','rsa:2048','-nodes','-days','1',
                    '-keyout',str(key),'-out',str(cert),'-subj','/CN=127.0.0.1',
                    '-addext','subjectAltName=IP:127.0.0.1'], check=True,stderr=subprocess.DEVNULL)
    with ThreadingHTTPServer(('127.0.0.1',0),Page) as server:
        server.outcome=queue.Queue()
        ctx=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        ctx.load_cert_chain(cert,key)
        server.socket=ctx.wrap_socket(server.socket,server_side=True)
        threading.Thread(target=server.serve_forever,daemon=True).start()
        origin='https://127.0.0.1:'+str(server.server_port)
        options=webdriver.FirefoxOptions()
        options.add_argument('-headless')
        options.accept_insecure_certs=True  # Disposable WebDriver profile and self-signed loopback fixture
        with webdriver.Firefox(options=options, service=Service(executable_path=shutil.which('geckodriver'))) as driver:
            print('Firefox',driver.capabilities['browserVersion'],flush=True)
            wait=WebDriverWait(driver,25)
            pkg=tmp/'original.xpi'
            build(pkg)
            ident=driver.install_addon(str(pkg),temporary=True)
            print('Original add-on installed:',ident,flush=True)
            driver.uninstall_addon(ident)
            def switch_to(prefix):
                for handle in driver.window_handles:
                    driver.switch_to.window(handle)
                    if driver.current_url.startswith(prefix):
                        return handle
            for scheduled in (False,True):
                mode='schedule' if scheduled else 'home'
                fixture=tmp/(mode+'.xpi')
                build(fixture,origin,scheduled)
                ext=driver.install_addon(str(fixture),temporary=True)
                status=server.outcome.get(timeout=40)
                print('Firefox '+mode+':',status,flush=True)
                expected='Site reported success · 南-9' if scheduled else 'Test reached the participant form for 南-9'
                assert expected in status,status
                assert wait.until(lambda _:switch_to(origin+('/schedule' if scheduled else '/h5/index.html')))
                if scheduled:
                    assert driver.title.endswith('confirmed')
                    assert 'Mock booking only' in driver.find_element('tag name','body').text
                    print('PASS accelerated schedule with dummy member IDs, application details and Public No.')
                else:
                    assert driver.title.startswith('Offline test')
                    assert 'Appointment now' in driver.find_element('tag name','body').text
                    print('PASS preview reached the participant form without adding anyone or submitting.')
                driver.uninstall_addon(ext)
                driver.switch_to.window(driver.window_handles[0])
        server.shutdown()

if __name__=='__main__':
    with tempfile.TemporaryDirectory() as folder:
        run(Path(folder))
