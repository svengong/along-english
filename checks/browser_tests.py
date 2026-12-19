"""Run UI checks with disposable databases so they cannot edit the learner's library."""
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request

ROOT = Path(__file__).resolve().parents[1]


def run(name):
    with tempfile.TemporaryDirectory() as directory:
        with socket.socket() as sock:
            sock.bind(('127.0.0.1',0))
            port=sock.getsockname()[1]
        url=f'http://127.0.0.1:{port}/'
        host='0.0.0.0' if name in ('shared','lan','https') else '127.0.0.1'
        env=dict(os.environ,ALONG_PORT=str(port),ALONG_TEST_URL=url,ALONG_HOST=host,ALONG_DATA_DIR=directory)
        if name=='magpie':
            env['ALONG_BACKEND']='magpie'
        command='start'
        env['ALONG_HTTPS']='0'
        if name=='https':
            command='https'
            with socket.socket() as sock:
                sock.bind(('127.0.0.1',0))
                env['ALONG_HTTPS_PORT']=str(sock.getsockname()[1])
        service=subprocess.Popen(['./along',command],cwd=ROOT,env=env)
        try:
            for _ in range(100):
                if service.poll() is not None:
                    raise RuntimeError('temporary service failed')
                try:
                    with urllib.request.urlopen(url,timeout=1):
                        break
                except OSError:
                    time.sleep(.15)
            else:
                raise RuntimeError('temporary service timeout')
            subprocess.run(['node',f'checks/{name}.cjs',directory],cwd=ROOT,env=env,check=True)
        finally:
            service.terminate()
            service.wait(timeout=15)


if __name__=='__main__':
    for test in sys.argv[1:] or ['scenes','https','resume','shared','echo','lan','sustained','words']:
        run(test)
