"""Build an allowlisted source release. No environments, caches or private libraries."""
from pathlib import Path
import hashlib
import zipfile
import tomllib

ROOT=Path(__file__).resolve().parents[1]
FILES="""
LICENSE README.md CONTRIBUTING.md docs/guide.md docs/scenes.png THIRD_PARTY.md .gitignore along install.sh start.sh pyproject.toml uv.lock
启动口语老师.command 修复语音模型.command 知识库使用说明.md
知识库/我的知识库模板.md 知识库/订单平台.md
app/__init__.py app/acp.yml app/preset.mjs app/asr_models.py app/phones.py app/build_words.py
app/data/LICENSE.ecdict app/data/LICENSE.ipa app/data/course_words.json app/data/words.db
app/doctor.py app/compatible.py app/package.py app/providers.py app/magpie.py app/teacher.py app/words.py app/server.py app/shared.py app/scenes.py app/project.py app/https.py
web/index.html web/app.js web/audio.js web/context.js web/library.js web/settings.js web/mobile.js web/sync.js
web/dsh.js web/words.js web/recorder.js web/style.css web/panels.css web/cafe.svg web/down.svg
checks/test_asr_models.py checks/test_core.py checks/test_providers.py checks/test_http.py checks/http_local.py checks/lan.cjs
checks/browser_tests.py checks/test_shared.py checks/test_scenes.py checks/test_project.py checks/test_phones.py checks/project_demo.py checks/scenes.cjs checks/test_https.py checks/https.cjs checks/shared.cjs checks/resume.cjs checks/echo.cjs checks/magpie.cjs checks/words.cjs checks/sustained.cjs
""".split()


def main():
    version=tomllib.loads((ROOT/'pyproject.toml').read_text())['project']['version']
    out=ROOT/'dist'/f'Along-{version}-macOS-source.zip'
    out.parent.mkdir(exist_ok=True)
    with zipfile.ZipFile(out,'w',compression=zipfile.ZIP_DEFLATED) as archive:
        for name in FILES:
            path=ROOT/name
            if path.resolve()!=path or not path.is_file():
                raise ValueError(f'Invalid release file: {name}')
            archive.write(path,'Along/'+name)
    digest=hashlib.sha256(out.read_bytes()).hexdigest()
    out.with_suffix('.zip.sha256').write_text(f'{digest}  {out.name}\n')
    print(out)


if __name__=='__main__':main()
