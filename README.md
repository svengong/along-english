# Along · Mac 英语口语课堂

Practice spoken English on an Apple Silicon Mac. Speak in English or Chinese, hear an English reply and follow bilingual captions. Bring your own language model.

[安装](#快速安装) · [从工程生成练习](知识库使用说明.md#用工程练习英文技术交流) · [使用手册](docs/guide.md) · [开发与测试](CONTRIBUTING.md) · [MIT](LICENSE)

你可以用英语介绍自己做的项目，讲到一半切回中文问「这句话怎么说更地道」，再接着和老师讨论实现。June 先回应你的意思，必要时把语法和表达建议放进随堂笔记。点英文单词可查音标、听读音。

![选择自建场景、练习话题和老师角色](docs/scenes.png)

## 快速安装

支持 **Apple Silicon Mac（arm64）**，需要网络、系统英语音色 Samantha 和约 5 GB 可用空间。在终端运行一条命令即可安装。默认目录为 `~/Applications/Along`，不会覆盖已有目录。可先[查看安装脚本](install.sh)。

```sh
curl -fsSL https://raw.githubusercontent.com/svengong/along-english/v0.6.1/install.sh | /bin/zsh -f
```

脚本会下载源码，优先复用已有的 [uv](https://docs.astral.sh/uv/)，缺少时在项目内安装。它会准备独立的 Python 3.12 环境，按 `uv.lock` 安装依赖，下载并校验约 939 MB 的 SenseVoiceSmall 和 FSMN-VAD、约 318 MB 的可选音素模型，最后用合成英文测试语音识别。无需预装 Git 或 Homebrew。**对话大模型需自行提供**。

<details>
<summary>手动安装或修复下载</summary>

```sh
git clone https://github.com/svengong/along-english.git
cd along-english
./along install
```

也可以解压源码包，在目录中执行 `./along install`。依赖或语音模型下载中断时，在已创建的目录中重试同一命令即可。仅修复模型可执行 `./along models`。如果 Hugging Face 不可访问，音素辅助可能不可用，基础课堂仍可启动。

</details>

## 环境配置与启动

新安装可任选一种接入方式。**所有方式均无需安装 Magpie 或私有预设。**

### DSH ACP（默认）

安装 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)，确保终端可以运行 `dsh`，并在 `acp` 配置中准备至少一个可用的模型及凭据。

```sh
cd "$HOME/Applications/Along"
ALONG_HOST=127.0.0.1 ./along start
```

打开「设置」即可选择 ACP 提供的模型与思考强度。首次使用沿用 ACP 默认模型。供应商与密钥在 Mac 上由 DSH 管理，网页只读取模型选项。[查看自托管供应商配置示例](docs/guide.md#模型接入)。

### 直接连接兼容接口

准备支持 Chat Completions 的模型服务。把下面的地址和模型 ID 换成你的配置。接口需要密钥时用环境变量 `ALONG_LLM_KEY` 提供。模型需能按要求返回 JSON 和 Markdown。此方式不需要 DSH、Magpie 或额外预设。

```sh
cd "$HOME/Applications/Along"
export ALONG_LLM_URL='http://127.0.0.1:8889/v1'
export ALONG_MODEL='your-model-id'
ALONG_HOST=127.0.0.1 ./along start
```

**旧版 Magpie 用户**　如要继续按本机网关的实时清单选择模型，在安装目录执行一次 `./along backend magpie` 并重启。用 `./along backend dsh` 可恢复默认方式。

打开[本机课堂](http://127.0.0.1:17681/)，选场景后点「开始语音对话」。也可点键盘输入。按 Control+C 停止服务。对话模型及推理服务由使用者提供，未连接时仍可查词、听示例和执行本地自测。

| 环境变量 | 用途 | 默认值 |
|---|---|---|
| `ALONG_LLM_URL`、`ALONG_MODEL` | 兼容接口的基础地址及完整模型 ID，优先级最高 | 空 |
| `ALONG_BACKEND` | 本次使用 `dsh` 或 `magpie`，优先于 `./along backend` 保存的选项 | 新安装为 `dsh` |
| `ALONG_LLM_KEY` | 兼容接口的 Bearer 密钥，仅在 Mac 终端设置 | 空 |
| `ALONG_HOST`、`ALONG_PORT` | HTTP 监听地址与端口 | `0.0.0.0`、`17681` |
| `ALONG_HTTPS_PORT` | 手机 HTTPS 端口 | `17682` |
| `ALONG_DATA_DIR` | 共享数据和证书目录 | 项目内 `.along/` |
| `ALONG_PHONES` | 设为 `0` 跳过可选音素模型的安装或运行 | 可用时供本轮勾选 |

以上终端变量只对当前会话及子进程生效。使用兼容接口时请在配置过变量的终端启动。请勿将密钥写入仓库。

## 从工程生成口语练习

1. 在 Mac 的本机课堂进入「场景与知识库 → 添加资料」，粘贴工程的绝对路径，点「读取并预览」。
2. 查看文件范围和当前模型。可在背景里补充想讲的模块或面试目标，点「确认分析源码」。
3. 模型自行检索代码和测试，归纳有实际内容的聊天场景、角色和话题。检查数字和实现细节，编辑并保存。练习时单独授权老师参考知识库。

例如，快递柜项目可以练习 *How do you calculate the pickup deadline for a chilled parcel?*，再向同事解释代码中不同包裹的时限。大工程按需检索，生成后可核对哪些文件实际提供给了模型。详见[读取边界与模板](知识库使用说明.md)。

## 音素辅助

在开始练习时勾选「本次附上录音识别的音素」。Mac 会直接从 15 秒以内的录音估计音素，连同本轮转写一起发给老师，帮助辨别近音词。默认关闭，原声不发给对话模型。音素会有错漏，尤其是中文、混说和噪声环境。详见[使用范围](docs/guide.md#音素辅助和转写)。

## 手机和数据

- **默认无登录**。直接运行 `./along start` 或 `./along https` 时会监听所有 IPv4 接口，能连接的人可以使用模型、修改和删除共享数据。上面的快速启动命令仅监听本机。请勿将无认证服务直接暴露到公网。
- 在可信网络使用手机麦克风时，在 Mac 运行 `./along https`，按[手机访问指南](docs/guide.md#用手机直接说话)核对证书、建立信任。普通局域网 HTTP 地址支持文字输入与手动上传录音。
- 语音转写、系统朗读和基础词典在本机运行。**选择云端模型会发送对话文字以及你确认提供的资料或源码**。使用前请核对模型和数据权限。点击在线补查才会向外部词典发送单词。
- 知识库、设置和可选文字记录保存在 Mac 的 `.along/classroom.sqlite3`，可跨设备继续。发音评测尚未实现。跟读支持录音、回听和核对转写。

[操作与故障排查](docs/guide.md) · [订单平台示例](知识库/订单平台.md) · [第三方许可](THIRD_PARTY.md) · [源码版本](https://github.com/svengong/along-english/releases)
