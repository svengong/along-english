#!/bin/zsh
set -eu
cd "${0:A:h}"
./along models
echo '校验完成。如课堂正在运行，请重启课堂。'
