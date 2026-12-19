#!/bin/zsh
# Public bootstrap. Keep the download and install in a function for pipe-based use.
install_along() (
  emulate -L zsh
  set -eu
  setopt pipefail
  umask 077
  local version=v0.6.2
  local dest="${ALONG_INSTALL_DIR:-$HOME/Applications/Along}"
  if [[ "$(uname -s)/$(uname -m)" != Darwin/arm64 ]]; then
    echo '需要 Apple Silicon Mac 和原生 arm64 终端。' >&2
    exit 1
  fi
  if [[ -e "$dest" || -L "$dest" ]]; then
    echo "目标已存在，未覆盖 $dest。若上次依赖或模型下载中断，请运行以下命令。" >&2
    printf 'cd %q && ./along install\n' "$dest" >&2
    exit 1
  fi
  mkdir -p "${dest:h}"
  local work="$(mktemp -d "${dest:h}/.along-install.XXXXXXXX")"
  [[ -n "$work" && -d "$work" ]] || exit 1
  trap 'rm -rf -- "$work"' EXIT
  echo "下载 Along $version …"
  /usr/bin/curl --retry 3 -fsSL "https://codeload.github.com/svengong/along-english/tar.gz/refs/tags/$version" -o "$work/source.tar.gz"
  mkdir "$work/app"
  /usr/bin/tar -xzf "$work/source.tar.gz" -C "$work/app" --strip-components 1
  [[ -x "$work/app/along" && -f "$work/app/uv.lock" && ! -e "$dest" ]] || exit 1
  mv "$work/app" "$dest"
  cd "$dest"
  ./along install
  echo '安装完成。配置对话模型后，运行以下命令。'
  printf 'cd %q && ALONG_HOST=127.0.0.1 ./along start\n' "$dest"
)
install_along
