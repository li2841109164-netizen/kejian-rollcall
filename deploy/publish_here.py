"""Update the claimed Kejian site from the repository's protected publishing secret."""
import hashlib
import json
import mimetypes
import os
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

root = Path(__file__).resolve().parents[1]
slug = 'steady-plover-h2jh'
api = 'https://here.now/api/v1/publish/' + slug
token = os.environ.get('HERENOW_API_KEY', '').strip()
if not token:
    raise SystemExit('Set the HERENOW_API_KEY repository secret before publishing.')

def request(method, url, body=None):
    data = None if body is None else json.dumps(body).encode()
    headers = {'Authorization': 'Bearer ' + token, 'X-HereNow-Client': 'codex/github-actions',
               'Content-Type': 'application/json'}
    try:
        with urlopen(Request(url, data=data, headers=headers, method=method), timeout=90) as response:
            return json.load(response)
    except HTTPError as exc:
        raise SystemExit(f'Hosting API {method} returned HTTP {exc.code}.') from None

# Use a strict allowlist: source history, tests, secrets and class exports never enter the site.
files = [root / p for p in ('index.html','en.html','mic-check.html','.herenow/proxy.json')]
for folder in ('account','speech','downloads'):
    files.extend(sorted(f for f in (root / folder).rglob('*') if f.is_file()))
def describe(f):
    path = f.relative_to(root).as_posix()
    return {'path':path, 'size':f.stat().st_size, 'contentType':mimetypes.guess_type(path)[0] or 'application/octet-stream',
            'sha256':hashlib.sha256(f.read_bytes()).hexdigest()}
manifest = {entry['path']:entry for entry in map(describe,files)}
owned = request('GET',api)
if owned.get('slug') != slug or owned.get('expiresAt'):
    raise SystemExit('Confirm the target is the claimed site.')
result = request('PUT',api,{'files':list(manifest.values())})
upload = result['upload']
def put(item):
    path = item['path']
    if path not in manifest or not item['url'].startswith('https://'):
        raise ValueError('Unrecognized upload target')
    headers = {'Content-Type':manifest[path]['contentType'], **(item.get('headers') or {})}
    for attempt in range(3):
        try:
            req = Request(item['url'],data=(root/path).read_bytes(),headers=headers,method='PUT')
            with urlopen(req,timeout=120) as res:
                if res.status//100!=2: raise OSError('Upload failed')
            return
        except OSError:
            if attempt==2: raise RuntimeError('Upload failed for '+path) from None
            time.sleep(2**attempt)
with ThreadPoolExecutor(max_workers=5) as pool:
    list(pool.map(put,upload['uploads']))
done = request('POST',api+'/finalize',{'versionId':upload['versionId']})
if not done.get('success'):
    raise SystemExit('Hosting did not confirm publication.')
if done.get('warnings'):
    print('The host reported publication warnings. Checking the live proxy.')
url = 'https://'+slug+'.here.now/'
for attempt in range(8):
    try:
        with urlopen(url+'teacher-api/health',timeout=15) as res:health=json.load(res)
        with urlopen(url,timeout=15) as res:page=res.read()
        if health.get('ready') and b'account/provider.js' in page:
            print('Verified existing site and account service:',url);break
    except (ValueError,OSError):
        pass
    time.sleep(3)
else:
    raise SystemExit('Published, but the account route or homepage could not be verified.')
