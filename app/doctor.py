"""Offline smoke check of application resources. No model prompt or real microphone."""
from pathlib import Path
import io
import shutil
import wave

from .server import COMPAT,asr,state,voice,teacher,phones
from .words import lookup


def main():
    import numpy as np
    if not lookup("coffee").get("ipa"):
        raise SystemExit('缺少内置词典，请恢复 app/data/words.db')
    print('✓ 离线词典')
    asr.boot()
    if state['asr']!='ready':
        raise SystemExit(state['asr_error'])
    with wave.open(io.BytesIO(voice('I would like to order a coffee, please.'))) as f:
        audio=np.frombuffer(f.readframes(f.getnframes()),'<i2')
        samples=np.interp(np.arange(0,len(audio),f.getframerate()/16000),np.arange(len(audio)),audio)
        if len(samples)<1600:
            raise SystemExit('系统朗读返回的音频过短，请在 Mac 终端运行 ./along doctor 并检查 Samantha 音色。')
        text=asr.decode(samples.astype('<i2').tobytes(),False)
        if not text:
            raise SystemExit('语音自测未识别出内容。')
        print('✓ Mac 英文合成 → 本地转写',text)
        if phones.enabled:
            sounds=phones.decode(samples.astype('<i2').tobytes())
            if sounds:
                print('✓ 本地音素',sounds)
            else:
                print('可选音素自测失败，可运行 ./along models 修复。')
    if COMPAT:
        teacher.read_catalog()
        print('✓ 已设置兼容模型接口，未调用推理')
    else:
        preset=Path.home()/'.dsh/profiles/web/node_modules/@local/dsh-jianming-agent-preset'
        if not shutil.which('dsh') or not preset.is_dir():
            print('提示：未找到 DSH 简明预设，请配置兼容接口或安装 DSH 及预设。')
        else:
            print('✓ 已找到 DSH 和简明预设，未调用推理')
    print('运行 ./along start 启动课堂。')


if __name__=='__main__':
    main()
