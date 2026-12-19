"""Along classroom. HTTP and optional HTTPS share one application and ASR instance."""
import asyncio
import errno
from urllib.parse import urlsplit
import json
import os
from pathlib import Path
import re
import secrets
import signal
import subprocess
import tempfile
import threading
import time
from aiohttp import web
import ipaddress
import qrcode
from qrcode.image.svg import SvgPathImage
from .teacher import Teacher, TeacherError, InsufficientBalance, english
from .asr_models import resolve_models
from .words import lookup
from .shared import sync
from .scenes import prepare, SceneError, scene_prompt
from .project import confirmed_project
from .phones import Phones
from .https import ClassroomTLS, PUBLIC, provision
from .providers import GatewayError, backend
from .compatible import CompatibleTeacher

BASE=Path(__file__).resolve().parents[1]
DATABASE=Path(os.getenv('ALONG_DATA_DIR', BASE/'.along'))/'classroom.sqlite3'
PORT=int(os.getenv('ALONG_PORT','17681'))
HTTPS_PORT=int(os.getenv('ALONG_HTTPS_PORT','17682'))
TLS_DIR=DATABASE.parent/'https'
HOST=os.getenv('ALONG_HOST','0.0.0.0')
TOKEN=secrets.token_urlsafe(32)
WEB=BASE/'web'
# Load mutually dependent UI scripts in one response, including on hard refresh.
SCRIPTS=('context','library','audio','dsh','words','mobile','app','sync','settings')
FILES={'/':WEB/'index.html','/template.md':BASE/'知识库/我的知识库模板.md'}
FILES.update({'/'+f.name:f for f in WEB.iterdir() if f.suffix in {'.js','.css','.svg'}})
MIME={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript; charset=utf-8',
      '.md':'text/markdown; charset=utf-8','.svg':'image/svg+xml'}
BACKEND=backend()
teacher=CompatibleTeacher() if BACKEND=='compatible' else Teacher(BACKEND)
COMPAT=isinstance(teacher,CompatibleTeacher)
jobs={}
state={'asr':'loading','teacher':'loading'}
voice_slots=threading.BoundedSemaphore(3)


class Recognition:
    def __init__(self):
        self.lock=threading.Lock()
        self.ready=threading.Event()
        self.model=None

    def boot(self):
        try:
            sv,vad=resolve_models()
            import numpy as np
            from funasr import AutoModel
            self.model=AutoModel(model=str(sv),vad_model=str(vad),device='cpu',ncpu=1,
                                 disable_update=True,disable_pbar=True)
            self.np=np
            state['asr']='ready'
        except Exception as e:
            state['asr_error']='语音模型缺失或损坏，请运行「修复语音模型.command」并重启课堂。' if isinstance(e,FileNotFoundError) else '语音模型加载失败，请检查启动窗口。'
            state['asr']='error'
            print(f"ASR startup: {type(e).__name__}: {e}\n{state['asr_error']}",flush=True)
        finally:
            self.ready.set()

    def decode(self,raw,partial):
        if len(raw)%2 or len(raw)>32000*62 or len(raw)<3200:
            raise ValueError('PCM format')
        if not self.ready.wait(25) or not self.model:
            raise TeacherError(state.get('asr_error','本地语音识别未就绪，请检查 FunASR 模型或改用键盘。'))
        with self.lock:
            arr=self.np.frombuffer(raw,dtype='<i2').astype('float32')/32768
            if self.np.abs(arr).max()<.002:
                return ''
            if partial:
                arr=self.np.pad(arr,(0,8000))
            result=self.model.generate(input=arr,language='auto',use_itn=True,disable_pbar=True)
        raw_text=' '.join(item.get('text','') for item in result)
        if '<|nospeech|>' in raw_text.lower() and '<|speech|>' not in raw_text.lower():
            return ''
        return re.sub(r'<\|[^|]*\|>','',raw_text).strip()


asr=Recognition()
phones=Phones()


def voice(text):
    if not english(text):
        raise ValueError('English text required')
    with voice_slots, tempfile.TemporaryDirectory(prefix='along-speech-') as directory:
        path=Path(directory)/'voice.wav'
        subprocess.run(['/usr/bin/say','-v','Samantha','-r','164','-o',str(path),
            '--file-format=WAVE','--data-format=LEI16@22050'],input=text.encode(),check=True,
            stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=16)
        audio=path.read_bytes()
        if len(audio)<3500:
            raise TeacherError('本机合成失败，请检查 Samantha 英文音色。')
        return audio


def addresses():
    if HOST!='0.0.0.0':
        return [HOST]
    try:
        output=subprocess.check_output(['/sbin/ifconfig'],text=True,timeout=3)
        network=''
        result=[]
        for line in output.splitlines():
            if line and not line[0].isspace():
                network=line.split(':')[0]
            elif line.strip().startswith('inet ') and network.startswith(('en','utun')):
                address=line.split()[1]
                if not ipaddress.ip_address(address).is_link_local:
                    result.append(address)
        return list(dict.fromkeys(result))
    except (OSError,subprocess.SubprocessError):
        return []


def phone_url(hosts):
    for host in hosts:
        if not ipaddress.ip_address(host).is_loopback:
            return f'http://{host}:{PORT}/'
    return ''


project_lock = asyncio.Lock()


async def analyze(data):
    # Keep repository contents out of the warm classroom and its session storage.
    scene_prompt(data)
    async with project_lock:
        project = await confirmed_project(data['project'])
        analyst = CompatibleTeacher() if COMPAT else Teacher(BACKEND)
        try:
            return await analyst.run(data,scene=True,project=project)
        finally:
            await analyst.close()


async def answer(data, *, scene=False):
    key=data['id']
    if not isinstance(key,str) or not re.fullmatch(r'[\w-]{8,80}',key):
        raise ValueError
    if key in jobs or len(jobs)>=4:
        raise TeacherError('老师正在处理其他发言，请稍后重试。')
    reviewing = scene and 'project' in data
    task=jobs[key]=asyncio.create_task(analyze(data) if reviewing else teacher.run(data,scene=scene))
    try:
        output=await asyncio.wait_for(task,300 if reviewing else 65)
        if reviewing:
            return output
        state['teacher']='ready'
        return output
    except TimeoutError:
        raise TeacherError('本轮等待超时，请稍后重试。') from None
    except asyncio.CancelledError:
        if asyncio.current_task().cancelling():
            raise
        return {'cancelled':True}
    except InsufficientBalance:
        if not reviewing:
            state['teacher']='insufficient_balance'
        raise
    except TeacherError:
        if not reviewing:
            state['teacher']='error'
        raise
    finally:
        jobs.pop(key,None)


def error(text,status):
    return web.json_response({'error':text},status=status)


@web.middleware
async def protect(request,handler):
    # Open access. X-Along is a same-origin request guard, not a password.
    host=request.headers.get('Host','')
    if not re.fullmatch(r'[a-zA-Z0-9._-]+(:[0-9]{1,5})?',host):
        return error('无效地址',403)
    origin=request.headers.get('Origin')
    if origin and origin not in (f'http://{host}',f'https://{host}'):
        return error('请从课堂页面发起请求。',403)
    if request.path.startswith('/api/') and request.headers.get('Sec-Fetch-Site','none') not in ('none','same-origin'):
        return error('请从课堂页面发起请求。',403)
    if request.method=='POST' and not secrets.compare_digest(request.headers.get('X-Along','').encode(),TOKEN.encode()):
        return error('请刷新页面，重新连接课堂。',403)
    try:
        response=await handler(request)
    except web.HTTPRequestEntityTooLarge:
        response=error('内容太长，请拆成短句。',413)
    except (TeacherError,GatewayError,SceneError) as e:
        response=error(str(e),getattr(e,'status',503))
    except (TypeError,KeyError,ValueError,RecursionError):
        response=error('输入格式不正确，请确认文字或音频。',400)
    except web.HTTPException:
        raise
    except Exception as e:
        print('Along service:',type(e).__name__,flush=True)
        response=error('课堂服务暂时不可用，请重试。',503)
    response.headers.update({
        'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
        'Referrer-Policy':'no-referrer','Cross-Origin-Resource-Policy':'same-origin',
        'Permissions-Policy':'microphone=(self), camera=()',
        'Content-Security-Policy':"default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'; media-src 'self' blob:; style-src 'self' 'unsafe-inline'"})
    return response


async def get(request):
    key=request.path
    tls=request.app.get(TLS)
    local=request.remote in ('127.0.0.1','::1')
    lan=request.app[LAN]
    secure_url=tls.url(urlsplit(lan).hostname) if tls and lan else ''
    if key=='/api/status':
        catalog=teacher.catalog
        menu=catalog.menu() if catalog else {'models':[],'efforts':{}}
        # Only show the LAN shortcut on the Mac itself.
        link=str(lan) if local and lan else ''
        https=None
        if tls:
            url=secure_url if local else tls.url(request.host.split(':')[0])
            https=dict(url=url,name=tls.name,fingerprint=tls.fingerprint)
        return web.json_response(dict(state,application='Along',phones=phones.enabled,token=TOKEN,phone=link,https=https,compatible=COMPAT,backend=BACKEND,**menu))
    if tls and key=='/'+PUBLIC:
        return web.Response(body=tls.root,content_type='application/x-x509-ca-cert',
                            headers={'Content-Disposition':f'inline; filename="{PUBLIC}"'})
    if local and lan and (key=='/phone.svg' or (tls and key=='/root.svg')):
        target=str(lan)+PUBLIC if key=='/root.svg' else secure_url or str(lan)
        svg=qrcode.make(target,image_factory=SvgPathImage).to_string()
        return web.Response(body=svg,content_type='image/svg+xml')
    if key=='/classroom.js':
        bundle=b'\n;\n'.join((WEB/(name+'.js')).read_bytes() for name in SCRIPTS)
        return web.Response(body=bundle,headers={'Content-Type':MIME['.js']})
    f=FILES.get(key)
    if f:
        return web.Response(body=f.read_bytes(),headers={'Content-Type':MIME[f.suffix]})
    return error('页面不存在',404)


async def post(request):
    path=request.path
    audio=path in ('/api/asr','/api/asr/partial')
    if request.headers.get('Content-Encoding','identity')!='identity':
        return error('不支持该编码',415)
    limit=8_000_000 if path=='/api/sync' else 2_000_000 if audio else 220_000
    if request.content_length is None or not 0<=request.content_length<=limit:
        return error('内容太长，请拆成短句。',413)
    async with asyncio.timeout(15):
        raw=await request.read()
    if audio:
        start=time.monotonic()
        async with request.app[DECODE]:
            text=await asyncio.to_thread(asr.decode,raw,path.endswith('/partial'))
        extra={}
        if text and path=='/api/asr' and request.query.get('phones')=='1' and phones.enabled:
            sounds=await asyncio.to_thread(phones.decode,raw)
            if sounds:
                extra['phones']=sounds
        return web.json_response({'text':text,'ms':round((time.monotonic()-start)*1000),**extra})
    data=json.loads(raw)
    if not isinstance(data,dict):
        raise ValueError
    if path=='/api/sync':
        return web.json_response(await asyncio.to_thread(sync,DATABASE,data))
    if path=='/api/voice':
        return web.Response(body=await asyncio.to_thread(voice,data['text']),content_type='audio/wav')
    if path=='/api/word':
        try:
            return web.json_response(await asyncio.to_thread(lookup,data['word'],data.get('online')))
        except OSError:
            return error('开放词典暂时连不上，请稍后重试。',502)
    if path=='/api/models':
        if COMPAT:
            teacher.catalog=teacher.read_catalog()
        else:
            await teacher.models(refresh=data.get('refresh') is True)
        return web.json_response(dict(teacher.catalog.menu(),compatible=COMPAT,backend=BACKEND))
    if path=='/api/efforts' and BACKEND=='dsh':
        if not isinstance(data.get('model'),str):
            raise ValueError('model')
        return web.json_response(await teacher.levels(data['model']))
    if path in ('/api/scene/source','/api/scene'):
        local=(request.remote in ('127.0.0.1','::1') and request.host.split(':')[0] in ('127.0.0.1','localhost')
               and request.headers.get('Origin')==request.scheme+'://'+request.host)
        if path=='/api/scene/source':
            return web.json_response(await prepare(data.get('text'),local))
        if 'project' in data and not local:
            raise SceneError('仅允许 Mac 本机课堂分析工程。')
        return web.json_response(await answer(data,scene=True))
    if path=='/api/ask':
        return web.json_response(await answer(data))
    if path=='/api/cancel':
        task=jobs.get(data['id'])
        if task:task.cancel()
        return web.json_response({'ok':True})
    return error('接口不存在',404)


async def warm():
    try:
        await asyncio.wait_for(teacher.run(),50)
        state['teacher']='ready'
    except Exception as e:
        state['teacher']='error'
        print('Teacher startup:',type(e).__name__,flush=True)


LAN=web.AppKey('phone',str)
TLS=web.AppKey('tls',ClassroomTLS)
DECODE=web.AppKey('decode',asyncio.Semaphore)


async def lifecycle(app):
    threading.Thread(target=asr.boot,daemon=True).start()
    startup=asyncio.create_task(warm())
    yield
    pending=[startup,*jobs.values()]
    for task in pending:task.cancel()
    await asyncio.gather(*pending,return_exceptions=True)
    await teacher.close()


def application(tls=None):
    app=web.Application(middlewares=[protect],client_max_size=8_000_001)
    app[LAN]=phone_url(tls.hosts if tls else addresses())
    if tls:
        app[TLS]=tls
    app[DECODE]=asyncio.Semaphore(2)
    app.router.add_get('/{path:.*}',get)
    app.router.add_post('/api/{path:.*}',post)
    app.cleanup_ctx.append(lifecycle)
    return app


async def serve(app):
    runner=web.AppRunner(app,access_log=None,shutdown_timeout=3,handler_cancellation=True)
    stopped=asyncio.Event()
    loop=asyncio.get_running_loop()
    for sig in (signal.SIGINT,signal.SIGTERM):
        loop.add_signal_handler(sig,stopped.set)
    await runner.setup()
    try:
        tls=app.get(TLS)
        if tls:
            await web.TCPSite(runner,HOST,tls.port,ssl_context=tls.context).start()
        await web.TCPSite(runner,HOST,PORT).start()
        print(f'Along · http://127.0.0.1:{PORT}/',flush=True)
        if app[LAN]:
            print(f'手机访问 {app[LAN]}\nHTTP 明文，无登录。可连接此服务的人均可使用模型并读写共享资料、记录和设置。',flush=True)
        if tls:
            print(f'手机语音 {tls.url(urlsplit(app[LAN]).hostname) if app[LAN] else tls.url("127.0.0.1")}\n'
                  f'在 Mac 打开「手机访问」，核对根证书后在手机上安装。\n'
                  f'{tls.name} · SHA-256\n{tls.fingerprint}\n公开证书 {TLS_DIR/PUBLIC}',flush=True)
        await stopped.wait()
    finally:
        await runner.cleanup()


def main():
    enabled=os.getenv('ALONG_HTTPS','1' if TLS_DIR.exists() else '0')=='1'
    if enabled and (not 1<=HTTPS_PORT<=65535 or HTTPS_PORT==PORT):
        raise SystemExit('请设置独立的 ALONG_HTTPS_PORT，默认 17682。')
    try:
        tls=provision(TLS_DIR,addresses(),HTTPS_PORT) if enabled else None
        asyncio.run(serve(application(tls)))
    except OSError as error:
        if error.errno==errno.EADDRINUSE:
            raise SystemExit('课堂端口已被占用，请先停止原服务或更换端口。') from None
        raise


if __name__=='__main__':
    main()
