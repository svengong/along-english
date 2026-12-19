# 参与开发

使用 Apple Silicon Mac。运行 `./along install` 后，Python 位于 `.venv/bin/python`。前端为普通 HTML、CSS 和 JavaScript，由后端按顺序加载，无需打包工具。开发时可用 `ALONG_DATA_DIR="$(mktemp -d)" ALONG_HOST=127.0.0.1 ./along start` 启动临时课堂。停止服务后自行保管或清理临时目录。

## 从哪开始

| 位置 | 负责内容 |
|---|---|
| `app/server.py`、`app/shared.py` | HTTP、课堂生命周期、SQLite 同步 |
| `app/asr_models.py`、`app/phones.py` | 语音资源校验下载、可选声学音素提取 |
| `app/teacher.py`、`app/compatible.py` | ACP 与 Chat Completions 两种后端 |
| `app/project.py`、`app/scenes.py` | 只读工程快照、检索、网页预览、场景格式 |
| `web/app.js`、`web/audio.js`、`web/recorder.js` | 对话、授权、播放与收音 |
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

可追加测试名，例如 `scenes echo`。测试使用临时数据库、模拟回答和虚拟麦克风。HTTPS 和局域网用例需要网络接口。单独的 `magpie` 用例要求本地网关。可选的 `ALONG_BACKEND=magpie .venv/bin/python -B -m checks.project_demo` 需要 DSH 和 Magpie 的 Splash 路由，会将脚本生成的快递柜示例发给该路由，以验证多轮检索。运行前先确认路由，模型输出有随机性。

## 提交和打包

提交时附复现步骤和测试结果。请用虚构材料，避免提交个人会话、公司源码、私钥、模型权重和运行日志。涉及新文件时更新 `app/package.py` 的分发清单，运行 `./along package` 检查源码包。更新项目版本时同步更新 `pyproject.toml`、`uv.lock` 和 `install.sh` 的标签。
