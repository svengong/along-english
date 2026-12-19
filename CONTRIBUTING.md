# 参与开发

使用 Apple Silicon Mac。运行 `./along install` 后，Python 位于 `.venv/bin/python`。前端为普通 HTML、CSS 和 JavaScript，由后端按顺序加载，无需打包工具。开发时可用 `ALONG_DATA_DIR="$(mktemp -d)" ALONG_HOST=127.0.0.1 ./along start` 启动临时课堂。停止服务后自行保管或清理临时目录。

## 从哪开始

| 位置 | 负责内容 |
|---|---|
| `app/server.py`、`app/shared.py` | HTTP、课堂生命周期、SQLite 同步 |
| `app/asr_models.py`、`app/phones.py` | 语音资源校验下载、可选声学音素提取 |
| `app/teacher.py`、`app/compatible.py` | ACP 与 Chat Completions 两种后端 |
| `app/project.py`、`app/scenes.py` | 只读工程快照、检索、网页预览、场景格式 |
| `web/app.js`、`web/audio.js`、`web/recorder.js` | 对话、练习设置、播放与收音 |
| `web/context.js`、`web/settings.js`、`web/sync.js` | 知识库、设置和多端同步 |

## 验证

```sh
uv lock --check
.venv/bin/python -B -m unittest discover -s checks -p 'test_*.py'
./along doctor
```

浏览器测试需 Chrome、Node 和可供 Node 加载的 playwright-core。安装测试依赖并启动隔离课堂。

```sh
npm install --no-save --no-package-lock playwright-core
.venv/bin/python -B checks/browser_tests.py
```

可追加测试名，例如 `scenes echo`。测试使用临时数据库、模拟回答和虚拟麦克风。HTTPS 和局域网用例需要网络接口。

### 可选的实机测试

- `.venv/bin/python -B -m checks.project_demo` 会列出 DSH ACP 声明的模型。确认路由可信后，把完整模型键作为唯一参数再次运行，脚本会把虚构快递柜工程发给对应的模型，以检查多轮阅读和业务规则提取。
- `.venv/bin/python -B -m checks.phoneme_ab` 使用 Mac Samantha 合成 16 条英文录音，将同一条识别结果分别单独交给老师和附上音素交给老师。另有 6 对人为替换近音词的测试，输出中用 `injected` 标识，请与实际转写分开统计。脚本创建临时 DSH profile，使用本机 `127.0.0.1:8889/v1` 声明的首个模型，要求支持 low 思考强度和无鉴权本地推理。请先确认该地址是本地推理服务。不会访问课堂历史。
- 比较时以是否恢复原本的提问对象为准，措辞更流畅、笼统追问均不视为纠回漏词。模型输出存在随机性。合成语音不能代表真实学习者，音素序列不用于发音评测。

## 提交和打包

提交时附复现步骤和测试结果。请用虚构材料，避免提交个人会话、公司源码、私钥、模型权重和运行日志。涉及新文件时更新 `app/package.py` 的分发清单，运行 `./along package` 检查源码包。更新项目版本时同步更新 `pyproject.toml`、`uv.lock` 和 `install.sh` 的标签。
