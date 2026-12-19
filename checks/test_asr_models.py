"""Offline path resolution and repair checks using tiny, isolated files."""
import hashlib
import io
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from app import asr_models as models


class Models(unittest.TestCase):
    def setUp(self):
        folder=self.enterContext(tempfile.TemporaryDirectory())
        self.home=Path(folder)
        self.local=self.home/'private'
        self.enterContext(patch.object(models,'LOCAL',self.local))
        self.enterContext(patch.object(Path,'home',return_value=self.home))
        self.enterContext(patch.dict('os.environ',MODELSCOPE_CACHE=str(self.home/'other'),ALONG_PHONES='0'))
        data=b'weights'
        self.files={'model.pt':(len(data),hashlib.sha256(data).hexdigest())}
        self.enterContext(patch.object(models,'FILES',{m:self.files for m in (models.SPEECH,models.VAD)}))

    def put(self,directory):
        directory.mkdir(parents=True,exist_ok=True)
        (directory/'model.pt').write_bytes(b'weights')
        return directory

    def test_missing_model_explains_path(self):
        with self.assertRaisesRegex(FileNotFoundError,'SenseVoiceSmall.*model.pt'):
            models.resolve_models()

    def test_private_preferred_and_shared_fallback(self):
        local=self.put(self.local/models.SPEECH)
        shared=self.put(self.home/'other/models/iic'/models.SPEECH)
        vad=self.put(self.home/'.cache/modelscope/models'/('iic--'+models.VAD)/'snapshots/master')
        self.assertEqual(models.resolve_models(),(local,vad))
        (local/'model.pt').write_bytes(b'bad')
        self.assertEqual(models.resolve_models(),(shared,vad))

    def test_repair_checks_hash_and_skips_intact_files(self):
        file=self.put(self.local/models.SPEECH)/'model.pt'
        with patch.object(models.urllib.request,'urlopen') as fetch:
            models.download(models.SPEECH,'model.pt',*self.files['model.pt'])
            fetch.assert_not_called()
            file.write_bytes(b'corrupt')
            response=io.BytesIO(b'weights')
            response.status=200
            fetch.return_value=response
            models.download(models.SPEECH,'model.pt',*self.files['model.pt'])
            fetch.assert_called_once()
            self.assertEqual(file.read_bytes(),b'weights')
