import unittest
from unittest.mock import patch
from aiohttp.test_utils import TestClient, TestServer

from app import server
from app.phones import Phones, collapse
from app.teacher import prompt


class AcousticEvidence(unittest.IsolatedAsyncioTestCase):
    def test_ctc(self):
        self.assertEqual(collapse([4,4,0,4,3,5,5],{4:'ɪ',5:'t'}),'ɪ ɪ t')
        self.assertEqual(collapse([0,2,3,1],{}),'')
        phones=Phones()
        self.assertEqual(phones.decode(bytes(32000*16)),'')
        self.assertEqual(phones.decode(bytes(32000)),'')

    def test_consent(self):
        data=dict(text='a seat',phones='ə s iː t')
        with self.assertRaises(ValueError):
            prompt(data)
        self.assertIn('ə s iː t',prompt(dict(data,sharePhones=True)))
        self.assertNotIn('本轮声学音素估计',prompt({'text':'a seat'}))

    async def test_final_audio_only(self):
        app=server.application()
        app.cleanup_ctx.clear()
        headers={'X-Along':server.TOKEN}
        async with TestClient(TestServer(app)) as client:
            with patch.object(server.asr,'decode',return_value='a seat'), patch.object(server.phones,'enabled',True), \
                    patch.object(server.phones,'decode',return_value='ə s iː t') as decode:
                for endpoint in ('asr','asr/partial?phones=1','asr?phones=1'):
                    res=await client.post('/api/'+endpoint,headers=headers,data=bytes(16000))
                    self.assertEqual(res.status,200)
                    self.assertEqual('phones' in await res.json(),endpoint=='asr?phones=1')
                decode.assert_called_once()
