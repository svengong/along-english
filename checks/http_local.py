import json, urllib.request as u, urllib.error, time
host='http://127.0.0.1:17681'
token=json.load(u.urlopen(host+'/api/status'))['token']
def request(path,data,origin=host,auth=token):
    raw=json.dumps(data).encode() if type(data)==dict else data
    req=u.Request(host+'/api/'+path,raw,headers={'X-Along':auth,'Origin':origin})
    try:
        with u.urlopen(req,timeout=65) as res:
            return res.status,res.read()
    except urllib.error.HTTPError as e:return e.code,e.read()
assert request('ask',{},auth='bad')[0]==403
assert request('ask',{},origin='http://localhost:8081')[0]==403
assert request('ask',{'context':'must not be sent'})[0]==400
assert request('voice',{'text':'中文'})[0]==400
t=time.monotonic()
code,wav=request('voice',{'text':'We could reschedule the meeting.'})
print('voice',code,len(wav),round(time.monotonic()-t,2))
assert wav[:4]==b'RIFF'
assert json.loads(request("asr",bytes(32000))[1])["text"]==""
print('health checks passed')
