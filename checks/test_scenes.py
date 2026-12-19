import socket
import tempfile
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, patch
from aiohttp.test_utils import TestClient, TestServer
from app import server
from app.scenes import PageText, SceneError, parse_scene, prepare, public_socket, scene_prompt
from app.teacher import Teacher, prompt
from app.providers import AcpCatalog

SAMPLE = '# Delivery\n学员：开发者\n老师：客户\n## Review\n提问：What changed? | 有什么变化？'


class Scenes(unittest.IsolatedAsyncioTestCase):
    async def test_directory_scope(self):
        with tempfile.TemporaryDirectory() as path:
            project=Path(path)
            (project/'README.md').write_text('Important facts\npassword = hidden text')
            (project/'src').mkdir()
            (project/'src'/'main.py').write_text('do not send code')
            (project/'.env').write_text('credentials')
            (project/'docs').mkdir()
            (project/'docs'/'guide.md').write_text('Helpful guide')
            (project/'docs'/'other.md').symlink_to(project/'.env')
            with self.assertRaises(SceneError):
                await prepare(path,False)
            text=(await prepare(path,True))['text']
            for name in ('Important facts','src/main.py','Helpful guide'):
                self.assertIn(name,text)
            for name in ('hidden text','do not send code','credentials','.env','other.md'):
                self.assertNotIn(name,text)

    def test_readable_public_pages(self):
        parser=PageText()
        parser.feed('<style>no</style><p>Hello &amp; welcome!</p><script>no</script>')
        self.assertEqual(parser.lines,['Hello & welcome!'])
        for ip in ('127.0.0.1','192.168.1.1','169.254.169.254','0.0.0.0','224.0.0.1'):
            with self.assertRaises(SceneError):
                public_socket((socket.AF_INET,socket.SOCK_STREAM,6,'',(ip,443)))

    async def test_scene_protocol(self):
        data=dict(text='Synthetic question',model='test',effort='high')
        with self.assertRaises(SceneError):
            scene_prompt(data)
        with self.assertRaises(SceneError):
            parse_scene('# empty')
        self.assertEqual(parse_scene('```markdown\n'+SAMPLE+'\n```')['markdown'],SAMPLE)
        t=Teacher()
        t.catalog=AcpCatalog({'test':{'value':'test','name':'Test','group':'Local'}},'test')
        t.start=AsyncMock()
        t.session=AsyncMock(return_value='scene-session')
        t.call=AsyncMock(side_effect=[({'stopReason':'end_turn'},'invalid'),
                                      ({'stopReason':'end_turn'},SAMPLE),({},'')])
        result=await t.run(dict(data,consent=True),scene=True)
        self.assertEqual(result['markdown'],SAMPLE)
        t.session.assert_awaited_once_with('test','high')
        self.assertIn(data['text'],t.call.await_args_list[0].args[1]['prompt'][0]['text'])
        self.assertIn('老师角色',prompt(dict(share=True,focus=True,context='客户')))
        self.assertNotIn('老师角色',prompt(dict(focus=True)))

    async def test_directory_gate(self):
        app=server.application()
        app.cleanup_ctx.clear()
        async with TestClient(TestServer(app)) as client:
            with tempfile.TemporaryDirectory() as path:
                (Path(path)/'README.md').write_text('Local facts')
                for host,expected in [('192.168.1.12:17681',422),('127.0.0.1:17681',200)]:
                    headers={'Host':host,'Origin':'http://'+host,'X-Along':server.TOKEN}
                    r=await client.post('/api/scene/source',headers=headers,json={'text':path})
                    self.assertEqual(r.status,expected)
            with patch.object(server.teacher,'run',new=AsyncMock(return_value={'markdown':SAMPLE})) as run:
                data={'id':'synthetic','text':'test','consent':True}
                result=await client.post('/api/scene',headers=headers,json=data)
                self.assertEqual((await result.json())['markdown'],SAMPLE)
                run.assert_awaited_once_with(data,scene=True)
