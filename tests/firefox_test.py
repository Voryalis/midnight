"""Install the original package, then run a loopback-only copy through preview."""
import json
import shutil
import ssl
import subprocess
import tempfile
import threading
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from selenium import webdriver
from selenium.webdriver.firefox.service import Service
from selenium.webdriver.support.ui import WebDriverWait

ROOT = Path(__file__).resolve().parents[1]
PACKAGE = ['manifest.json','plan.js','background.js','site.js','opening.html','popup.css','popup.js','popup.html']

class Page(BaseHTTPRequestHandler):
    def do_GET(self):
        body = (ROOT / 'tests/fixture.html').read_bytes()
        self.send_response(200)
        self.send_header('Content-Type','text/html; charset=utf-8')
        self.end_headers()
        self.wfile.write(body)

def build(path, origin=None):
    files = {name:(ROOT/name).read_text() for name in PACKAGE}
    if origin:
        # Only the disposable test copy can access the fixture. The production files stay unchanged.
        manifest = json.loads(files['manifest.json'])
        manifest['host_permissions'] = ['https://127.0.0.1/*']
        manifest['content_scripts'][0]['matches'] = manifest['host_permissions']
        manifest['background']['scripts'].append('open-test.js')
        files['manifest.json'] = json.dumps(manifest)
        files['plan.js'] = files['plan.js'].replace("u.hostname!=='seat.lib.bit.edu.cn'||u.port",f"u.origin!=='{origin}'")
        files['background.js'] = files['background.js'].replace('seat.lib.bit.edu.cn','127.0.0.1')
        files['open-test.js'] = """
browser.runtime.onInstalled.addListener(async () => {
  await browser.storage.local.set({entry:'%s/region'});
  await browser.tabs.create({url:browser.runtime.getURL('popup.html')});
});
""" % origin
    with zipfile.ZipFile(path,'w') as archive:
        for name,source in files.items():
            archive.writestr(name,source)

def run(tmp):
    key,cert=tmp/'key.pem',tmp/'cert.pem'
    subprocess.run(['openssl','req','-x509','-newkey','rsa:2048','-nodes','-days','1',
                    '-keyout',str(key),'-out',str(cert),'-subj','/CN=127.0.0.1',
                    '-addext','subjectAltName=IP:127.0.0.1'], check=True,stderr=subprocess.DEVNULL)
    with ThreadingHTTPServer(('127.0.0.1',0),Page) as server:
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
            fixture=tmp/'loopback.xpi'
            build(fixture,origin)
            driver.install_addon(str(fixture),temporary=True)
            def switch_to(prefix):
                for handle in driver.window_handles:
                    driver.switch_to.window(handle)
                    if driver.current_url.startswith(prefix):
                        return handle
            popup=wait.until(lambda _:switch_to('moz-extension://'))
            wait.until(lambda d:d.find_element('id','site').text.startswith(origin))
            driver.execute_script("document.getElementById('start').value='09:00'; document.getElementById('end').value='11:00';")
            driver.find_element('id','preview').click()
            def result(d):
                msg=d.find_element('id','message').text
                return msg if 'Test reached' in msg else False
            try:
                driver.switch_to.window(popup)
                print(wait.until(result),flush=True)
            finally:
                for h in driver.window_handles:
                    driver.switch_to.window(h)
                    print('Window:',driver.title,driver.find_element('tag name','body').text[:900],flush=True)
            assert switch_to(origin)
            assert driver.title.startswith('Offline test')
            assert 'Appointment now' in driver.find_element('tag name','body').text
            print('PASS preview reached the participant form without adding anyone or submitting.')
        server.shutdown()

if __name__=='__main__':
    with tempfile.TemporaryDirectory() as folder:
        run(Path(folder))
