"""Authenticated DEO managed-service client. Credentials are read from stdin only.

Pass one JSON line with key, path, optional method/body. The key is never printed.
Only this exact Site and /internal/v1 routes are accepted.
"""
import json
import ssl
import sys
import urllib.error
import urllib.request

if sys.stdin.isatty():
    import termios
    settings = termios.tcgetattr(sys.stdin)
    settings[3] &= ~termios.ECHO
    termios.tcsetattr(sys.stdin, termios.TCSANOW, settings)
print('Ready for managed-service JSON on stdin (input is hidden).', flush=True)
data = json.loads(sys.stdin.readline())
key = data.pop('key')
path = data['path']
if not path.startswith('/internal/v1/') or '?' in path or '#' in path:
    raise ValueError('Only managed-service routes are allowed')
body = json.dumps(data['body'], ensure_ascii=False).encode() if 'body' in data else None
request = urllib.request.Request('https://deo-tap.active-bee-9765.chatgpt.site' + path, data=body, method=data.get('method', 'GET'), headers={'Authorization': 'Bearer ' + key, 'User-Agent': 'Mozilla/5.0 DEO-TAP-managed-service', 'Content-Type': 'application/json'})
context = ssl.create_default_context(cafile='/etc/ssl/cert.pem')
try:
    response = urllib.request.urlopen(request, context=context, timeout=40)
except urllib.error.HTTPError as error:
    response = error
raw = response.read().decode()
try: result = json.loads(raw)
except ValueError: result = raw
print(json.dumps({'status': response.status, 'content_type': response.headers.get('Content-Type'), 'body': result}, ensure_ascii=False), flush=True)
