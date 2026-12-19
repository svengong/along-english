"""Optional acoustic evidence. Never infer pronunciation by looking up the transcript."""
import json
import os
from pathlib import Path
import threading

from .asr_models import verified

ROOT = Path(__file__).resolve().parents[1]/'.along/models/phones'
BASE = ('https://huggingface.co/onnx-community/wav2vec2-lv-60-espeak-cv-ft-ONNX/'
        'resolve/c69750f5043e5e1f8a71ab95dd3b98338c280c92/')
FILES = {
    'vocab.json': ('vocab.json',4637,'d732ab2456c0c017930001dc9af0b41b3b93d25b2eb9740bf9d925508d7d87d0'),
    'model.onnx': ('onnx/model_quantized.onnx',317712852,'3d1479b5c70836645a4310902479f7f7e8bbc8c16c58745d918804f4f6f9d120'),
}


def install_phones(download):
    for name,(remote,size,digest) in FILES.items():
        download('Wav2Vec2',name,size,digest,source=BASE+remote+'?download=true',folder=ROOT)
    print('✓ 本地音素模型')


def collapse(ids,labels):
    last = None
    tokens = []
    for code in ids:
        if last!=code and code>=4 and code in labels:
            tokens.append(labels[code])
        last = code
    return ' '.join(tokens) if len(tokens)>=2 else ''


class Phones:
    def __init__(self):
        self.lock = threading.Lock()
        self.model = None
        self.enabled = os.getenv('ALONG_PHONES')!='0' and all((ROOT/name).is_file() for name in FILES)

    def load(self):
        if not all(verified(ROOT/name,size,digest) for name,(_,size,digest) in FILES.items()):
            raise ValueError('phoneme model checksum')
        import onnxruntime as ort
        ort.disable_telemetry_events()
        opts = ort.SessionOptions()
        opts.intra_op_num_threads = 3
        opts.inter_op_num_threads = 1
        self.labels = {v:k for k,v in json.loads((ROOT/'vocab.json').read_text()).items()}
        self.model = ort.InferenceSession(str(ROOT/'model.onnx'),opts,providers=['CPUExecutionProvider'])

    def decode(self,raw):
        # Avoid lengthy second passes and queueing behind other recordings.
        if not self.enabled or not 8000<=len(raw)<=32000*15 or not self.lock.acquire(False):
            return ''
        try:
            import numpy as np
            x = np.frombuffer(raw,dtype='<i2').astype('float32') / 32768
            if x.std()<.001:
                return ''
            if self.model is None:
                self.load()
            x = (x-x.mean()) / np.sqrt(x.var()+1e-7)
            logits = self.model.run(['logits'],{'input_values':x[None,:]})[0][0]
            result = collapse(logits.argmax(-1).tolist(), self.labels)
            return result if len(result)<=1100 else ''
        except Exception as exc:
            self.enabled = False
            print('音素辅助已停用，继续基础转写。',type(exc).__name__,flush=True)
            return ''
        finally:
            self.lock.release()
