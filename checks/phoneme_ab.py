"""Opt-in paired comparison on synthetic speech, via a temporary local DSH route."""
import asyncio
import io
import json
import os
from pathlib import Path
import statistics
import tempfile
import time
from urllib.request import urlopen
import wave

import numpy as np

from app.server import asr, phones, voice
from app.teacher import Teacher

# No target word or reference text goes to the teacher except through ASR.
# The alternate is only used for a separate, deliberately corrupted transcript.
CASES = (
    ('What is a pull request?', None),
    ('How do I order a coffee politely?', None),
    ('What does ship mean?', 'What does sheep mean?'),
    ('What does sheep mean?', 'What does ship mean?'),
    ('What does seat mean?', 'What does sit mean?'),
    ('What does sit mean?', 'What does seat mean?'),
    ('What does live mean?', 'What does leave mean?'),
    ('What does leave mean?', 'What does live mean?'),
    ('What does cache invalidation mean?', None),
    ('Can you explain a race condition?', None),
    ('What is a Kubernetes pod?', None),
    ('What does idempotency mean?', None),
    ('How do I squash commits in Git?', None),
    ('What is the difference between a branch and a fork?', None),
    ('What is a mutex?', None),
    ('How do I use a webhook?', None),
)


def record(sentence):
    with wave.open(io.BytesIO(voice(sentence))) as f:
        samples=np.frombuffer(f.readframes(f.getnframes()),dtype='<i2')
        pcm=np.interp(np.arange(0,len(samples),f.getframerate()/16000),
                      np.arange(len(samples)),samples).astype('<i2').tobytes()
    text=asr.decode(pcm,False)
    start=time.perf_counter()
    sound=phones.decode(pcm)
    if not sound or not text:
        raise RuntimeError('Expected both a transcript and acoustic evidence')
    return text,sound,round((time.perf_counter()-start)*1000)


async def compare(teacher,key):
    asr.boot()
    times=[]
    for index,(sentence,alternate) in enumerate(CASES):
        text,sound,ms=record(sentence)
        times.append(ms)
        print(json.dumps(dict(index=index,reference=sentence,asr=text,phones=sound,ms=ms),ensure_ascii=False),flush=True)
        for kind,transcript in [('actual',text),('injected',alternate)]:
            if not transcript:
                continue
            for with_phones in ([True,False] if index%2 else [False,True]):
                args=dict(model=key,effort='low',text=transcript)
                if with_phones:
                    args.update(sharePhones=True,phones=sound)
                reply=await teacher.run(args)
                print(json.dumps(dict(index=index,kind=kind,with_phones=with_phones,
                                      answer=' '.join(pair[0] for pair in reply['say'])),ensure_ascii=False),flush=True)
    print('Cold and warm median (ms)',times[0],statistics.median(times[1:]))


async def main():
    # Keep the test independent of the learner's model selection and saved credentials.
    with tempfile.TemporaryDirectory() as tmp:
        os.environ.update(DSH_HOME=tmp,ALONG_TEST_KEY='local-test')
        route=Path(tmp)/'profiles/acp'
        route.mkdir(parents=True)
        url='http://127.0.0.1:8889/v1'
        with urlopen(url+'/models',timeout=5) as response:
            model=json.load(response)['data'][0]['id']
        print('Local model',model,flush=True)
        provider=dict(displayName='Speech AB',api='openai-completions',baseURL=url,
                      apiKeyEnv='ALONG_TEST_KEY',models=[dict(id=model,name='Local',input=['text'],
                      contextWindow=32768,reasoningEfforts={'low':'low','high':'high'})])
        (route/'cordis.patch.yml').write_text('- id: llm-pi-ai\n  config: '+json.dumps(
            dict(providers={'speech-test':provider}))+'\n')
        teacher=Teacher()
        try:
            catalog=await teacher.models()
            key=next(k for k,v in catalog.entries.items() if v.get('group')=='Speech AB')
            await compare(teacher,key)
        finally:
            await teacher.close()


if __name__=='__main__':
    asyncio.run(main())
