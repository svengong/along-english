"""No external model requests, no device capture."""
import os
import unittest
from unittest.mock import patch
from aiohttp import web
from aiohttp.test_utils import TestClient,TestServer
from app import server
from app.compatible import CompatibleTeacher
from app.teacher import TeacherError


class LAN(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        app=server.application()
        app.cleanup_ctx.clear()
        self.client=TestClient(TestServer(app))
        await self.client.start_server()
        self.addAsyncCleanup(self.client.close)

    async def test_same_origin_http(self):
        host='192.168.1.23:17681'
        headers={'Host':host,'Origin':'http://'+host}
        status=await (await self.client.get('/api/status',headers=headers)).json()
        headers['X-Along']=status['token']
        result=await self.client.post('/api/word',headers=headers,json={'word':'coffee'})
        self.assertEqual(result.status,200)
        self.assertIn('咖啡',(await result.json())['meaning'])
        headers['Origin']='http://other.invalid'
        result=await self.client.post('/api/word',headers=headers,json={'word':'coffee'})
        self.assertEqual(result.status,403)

    async def test_exposed_files(self):
        for path in ['/.env','/app/server.py','/.along/models','/README.md','/uv.lock','/app/data/words.db']:
            self.assertEqual((await self.client.get(path)).status,404)
        self.assertEqual((await self.client.post('/api/ask',json={})).status,403)

    async def test_compatible(self):
        seen=[]
        async def reply(request):
            seen.append(await request.json())
            return web.json_response({'choices':[{'message':{'content':'{"say":[["Hi!","你好！"]],"tip":null}'}}]})
        remote=web.Application()
        remote.router.add_post('/v1/chat/completions',reply)
        async with TestServer(remote) as api:
            with patch.dict(os.environ,ALONG_LLM_URL=str(api.make_url('/v1')),ALONG_MODEL='local-test',ALONG_LLM_KEY=''):
                teacher=CompatibleTeacher()
            with self.assertRaises(TeacherError):
                await teacher.run({'text':'hello','model':'another'})
            with self.assertRaises(ValueError):
                await teacher.run({'text':'hello','context':'private'})
            self.assertEqual((await teacher.run({'text':'hello'}))['say'][0][0],'Hi!')
            self.assertEqual([x['model'] for x in seen],['local-test'])
