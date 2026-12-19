import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import AsyncMock, patch

from aiohttp.test_utils import TestClient, TestServer
from app import server
from app.providers import AcpCatalog
from app.project import SceneError, Reader, confirmed_project, snapshot
from app.scenes import prepare
from app.teacher import Teacher

OUTPUT = '# ParcelDesk\n学员：工程师\n老师：评审者\n目标：解释规则\n'+''.join(
    f'## Topic {i}\n提问：How long? | 多久？\n表达：Seven hours. | 七小时。\n追问：Why? | 为什么？\n'
    for i in range(2))


class Projects(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.code = self.root/'src/api/core/parcel/service/logic.py'
        self.code.parent.mkdir(parents=True)
        self.code.write_text('def expires(): return 53\npassword = "hidden"\n')
        self.path = str(self.root)

    async def spec(self):
        result = await prepare(self.path,True)
        return dict(path=self.path,digest=result['project']['digest'],allowCode=True)

    async def test_scope_changes_and_filtering(self):
        for name in ['.env.py','credentials.ts','binary.go','large.js','config.json','node_modules/pkg/lib.js']:
            p=self.root/name
            p.parent.mkdir(exist_ok=True,parents=True)
            p.write_bytes(b'x'*524289 if name=='large.js' else b'\x00' if name=='binary.go' else b'hidden')
        (self.root/'link.py').symlink_to(self.code)
        (self.root/'dup').symlink_to(self.code.parent)
        os.mkfifo(self.root/'pipe.py')
        spec=await self.spec()
        project=await confirmed_project(spec)
        self.assertEqual(list(project.files),['src/api/core/parcel/service/logic.py'])
        self.assertNotIn('hidden',Reader(project).initial())
        with self.assertRaises(SceneError):
            await confirmed_project(dict(spec,allowCode=False))
        self.code.write_text('def expires(): return 7')
        with self.assertRaises(SceneError):
            await confirmed_project(spec)

    async def test_read_protocol(self):
        (self.root/'main.py').write_text('from parcel.service import logic\n')
        for i in range(4):
            (self.root/f'controller{i}.py').write_text('# filler\n'*1000)
        (self.root/'test_locker.py').write_text('assert expires()==53')
        project=snapshot(self.path)
        reader=Reader(project)
        self.assertEqual(reader.fetch('{"read":["../other.py","/etc/hosts"]}'),reader.fetch('{}'))
        self.assertIn('return 53',reader.fetch('{"search":["expires"]}'))
        self.assertNotIn('def expires',reader.fetch('{"read":[{"path":"src/api/core/parcel/service/logic.py","line":2}]}'))
        t=Teacher()
        t.catalog=AcpCatalog({'test':{'value':'test','name':'Test','group':'Local'}},'test')
        t.start=AsyncMock()
        t.session=AsyncMock(return_value='analysis')
        responses=['{"read":["src/api/core/parcel/service/logic.py"]}','{"done":true}','bad',OUTPUT]
        t.call=AsyncMock(side_effect=[({'stopReason':'end_turn'},s) for s in responses]+[({},'')])
        result=await t.run(dict(model='test',consent=True,text='Locker'),scene=True,project=project)
        calls=t.call.await_args_list
        self.assertTrue(all(call.args[1]['sessionId']=='analysis' for call in calls))
        self.assertNotIn('return 53',str(calls[0]))
        self.assertIn('return 53',str(calls[1]))
        self.assertNotIn('hidden',str(calls))
        self.assertIn('src/api/core/parcel/service/logic.py',result['review']['files'])
        self.assertEqual(result['markdown'],OUTPUT.strip())

    async def test_local_only_and_isolated(self):
        app=server.application()
        app.cleanup_ctx.clear()
        with patch.object(server,'Teacher') as create, patch.object(server,'COMPAT',False):
            create.return_value.run=AsyncMock(return_value={'markdown':OUTPUT})
            create.return_value.close=AsyncMock()
            async with TestClient(TestServer(app)) as client:
                data=dict(id='localproject',project=await self.spec(),consent=True,text='ParcelDesk')
                headers={'X-Along':server.TOKEN}
                for host in ['192.168.1.2','localhost.example.com','127.0.0.1']:
                    headers.update(Host=host,Origin='http://'+host)
                    response=await client.post('/api/scene',headers=headers,json=data)
                    self.assertEqual(response.status,200 if host=='127.0.0.1' else 422)
                create.return_value.run.assert_awaited_once()
                create.return_value.close.assert_awaited_once()
                with patch.object(server.teacher,'run',new=AsyncMock(return_value={})) as classroom:
                    await client.post('/api/ask',headers=headers,json=data)
                    classroom.assert_awaited_once_with(data,scene=False)

    async def test_small_project(self):
        ask=AsyncMock(return_value=OUTPUT)
        result=await Reader(snapshot(self.path)).review(ask,'context','template')
        ask.assert_awaited_once()
        self.assertIn('return 53',ask.await_args.args[0])
        self.assertEqual(result['review']['full'],1)
