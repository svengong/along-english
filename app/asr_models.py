"""Resolve local ASR files, or explicitly restore verified copies from ModelScope."""
from http.client import HTTPException
import hashlib
import os
from pathlib import Path
import time
import urllib.request

LOCAL=Path(__file__).resolve().parents[1]/'.along/models/iic'
SPEECH='SenseVoiceSmall'
VAD='speech_fsmn_vad_zh-cn-16k-common-pytorch'
# iic model repositories, master manifest checked 2026-12-17. Pin the actual bytes.
FILES={
    SPEECH:{
        'model.pt':(936291369,'833ca2dcfdf8ec91bd4f31cfac36d6124e0c459074d5e909aec9cabe6204a3ea'),
        'am.mvn':(11203,'29b3c740a2c0cfc6b308126d31d7f265fa2be74f3bb095cd2f143ea970896ae5'),
        'chn_jpn_yue_eng_ko_spectok.bpe.model':(377341,'aa87f86064c3730d799ddf7af3c04659151102cba548bce325cf06ba4da4e6a8'),
        'config.yaml':(1855,'f71e239ba36705564b5bf2d2ffd07eece07b8e3f2bbf6d2c99d8df856339ac19'),
        'configuration.json':(396,'02810a7f8e9e8aee10370a265f7e799728ce25b4c00cdbf4602b303ee395a38e'),
        'tokens.json':(352064,'a2594fc1474e78973149cba8cd1f603ebed8c39c7decb470631f66e70ce58e97'),
    },
    VAD:{
        'model.pt':(1721366,'b3be75be477f0780277f3bae0fe489f48718f585f3a6e45d7dd1fbb1a4255fc5'),
        'am.mvn':(8040,'6820fef9687708c4fc3fab2530179c8fcea6262daa25514380056cd8f6eb1754'),
        'config.yaml':(1215,'486861ca26ddb79081663b6179cb204c6bfae71c52f04aafc48a9e9d8dde1e93'),
        'configuration.json':(365,'7bce8867e37d55c3dd8f672695ced18077a2be199ea529a5d432d5350fc0acba'),
    }
}

def candidates(model):
    yield LOCAL/model
    roots=[Path.home()/'.cache/modelscope']
    if os.getenv('MODELSCOPE_CACHE'):
        roots.insert(0,Path(os.environ['MODELSCOPE_CACHE']).expanduser())
    for root in roots:
        for base in (root,root/'hub'):
            yield base/'models/iic'/model
            snapshots=base/'models'/f'iic--{model}'/'snapshots'
            if snapshots.is_dir():
                yield snapshots/'master'
                yield from sorted(snapshots.iterdir())


def resolve_model(model):
    problems=[]
    for directory in dict.fromkeys(candidates(model)):
        if directory!=LOCAL/model and not directory.is_dir():
            continue
        bad=[]
        for name,(size,_) in FILES[model].items():
            f=directory/name
            if not f.is_file() or not f.stat().st_size:
                bad.append(name)
            elif directory==LOCAL/model and f.stat().st_size!=size:
                bad.append(f'{name} (大小异常)')
        if not bad:
            return directory
        problems.append(f'{directory} 缺失或损坏 {", ".join(bad)}')
    raise FileNotFoundError('；'.join(problems))


def resolve_models():
    return resolve_model(SPEECH),resolve_model(VAD)


def verified(path,size,checksum):
    if not path.is_file() or path.stat().st_size!=size:
        return False
    with path.open('rb') as f:
        return hashlib.file_digest(f,'sha256').hexdigest()==checksum


def download(model,name,size,checksum,*,source=None,folder=None):
    path=(folder or LOCAL/model)/name
    if verified(path,size,checksum):
        return
    path.parent.mkdir(parents=True,exist_ok=True)
    part=path.with_suffix(path.suffix+'.part')
    url=source or f'https://www.modelscope.cn/models/iic/{model}/resolve/master/{name}'
    for attempt in range(4):
        offset=part.stat().st_size if part.is_file() else 0
        if offset>=size:
            offset=0
        print(f'下载 {model}/{name}，从 {offset} / {size} 字节开始',flush=True)
        try:
            req=urllib.request.Request(url,headers={'Range':f'bytes={offset}-'} if offset else {})
            with urllib.request.urlopen(req,timeout=60) as response:
                if response.status==200:
                    offset=0
                elif response.status!=206 or not response.headers.get('Content-Range','').startswith(f'bytes {offset}-'):
                    raise OSError('服务器没有返回预期的文件范围')
                with part.open('ab' if offset else 'wb') as f:
                    while buf:=response.read(1024*1024):
                        if f.tell()+len(buf)>size:
                            raise OSError('超过预期文件大小')
                        f.write(buf)
            if not verified(part,size,checksum):
                raise OSError('大小或 SHA-256 不符')
            part.replace(path)
            return
        except (OSError, HTTPException) as exc:
            if attempt==3:
                raise
            print(f'{exc}，准备重试',flush=True)
            time.sleep(2**attempt)


def install():
    for model,manifest in FILES.items():
        for name,meta in manifest.items():
            download(model,name,*meta)
    from .phones import install_phones
    if os.getenv('ALONG_PHONES')!='0':
        try:
            install_phones(download)
        except (OSError, HTTPException):
            print('可选音素模型下载失败，仍可使用基础转写。可再次运行 ./along models。')
    print(f'已校验语音模型 {LOCAL}',flush=True)


if __name__=='__main__':
    install()
