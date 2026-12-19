# 第三方资源说明

本项目代码使用 MIT 许可，依赖和数据各自保留其原有许可。

- [ECDICT](https://github.com/skywind3000/ECDICT) 的英汉释义及部分音标，随包提供 [许可](app/data/LICENSE.ecdict)。
- [ipa-dict](https://github.com/open-dict-data/ipa-dict) 的 en_US 美式音标，随包提供 [许可](app/data/LICENSE.ipa)。按原项目说明，英语数据基于 [cmudict-ipa](https://github.com/lingz/cmudict-ipa) 和 [syllabify](https://github.com/kylebgorman/syllabify)。组合后的词表以只读 SQLite 文件提供。
- [Free Dictionary API](https://dictionaryapi.dev/) 仅在点击在线补查时使用，在线词条按条目所示来源与许可使用。
- [SenseVoiceSmall](https://www.modelscope.cn/models/iic/SenseVoiceSmall) 和 [FSMN-VAD](https://www.modelscope.cn/models/iic/speech_fsmn_vad_zh-cn-16k-common-pytorch) 在首次安装时从 ModelScope 获取，权重不随源码分发。使用时应遵守各模型的许可条件。文件清单、大小和校验摘要在 app/asr_models.py 中。
- Python 运行环境及依赖由 [uv](https://docs.astral.sh/uv/) 按 uv.lock 安装，包括 [FunASR](https://github.com/modelscope/FunASR)、[PyTorch](https://pytorch.org/)、aiohttp、qrcode 和 [cryptography](https://cryptography.io/)。macOS 英文音色由系统提供。
- 对话模型和对应服务由部署者自行配置，DSH、Magpie、Splash、第三方模型、账户和凭据均不在源码包中。
- 可选音素辅助使用 [Meta Wav2Vec2 LV-60 eSpeak](https://huggingface.co/facebook/wav2vec2-lv-60-espeak-cv-ft) 的 [ONNX 量化版本](https://huggingface.co/onnx-community/wav2vec2-lv-60-espeak-cv-ft-ONNX)（Apache-2.0），安装时从 Hugging Face 下载并校验，权重和词表不随源码分发。推理由 [ONNX Runtime](https://github.com/microsoft/onnxruntime) 在本机执行。
