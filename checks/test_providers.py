"""Model discovery and routing must work without Magpie, optional presets or live keys."""
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import AsyncMock, patch

from app.providers import AcpCatalog, GatewayError, backend
from app.teacher import Teacher, TeacherError


def session(selected='route-A',sid='demo'):
    return {'sessionId':sid,'configOptions':[
        {'id':'model','currentValue':selected,'options':[
            {'name':'Local A','options':[{'value':'route-A','name':'Flash','description':'private'}]},
            {'name':'Local B','options':[{'value':'route-B','name':'Flash'}]}]},
        {'id':'reasoning_effort','currentValue':'high','options':[
            {'name':'Default','value':''},{'name':'High','value':'high'},{'name':'Low','value':'low'}]}]}


class Providers(unittest.IsolatedAsyncioTestCase):
    def test_modes(self):
        with tempfile.TemporaryDirectory() as folder,patch.dict(os.environ,{'ALONG_DATA_DIR':folder},clear=True):
            self.assertEqual(backend(),'dsh')
            (Path(folder)/'backend').write_text('magpie\n')
            self.assertEqual(backend(),'magpie')
            os.environ['ALONG_BACKEND']='dsh'
            self.assertEqual(backend(),'dsh')
            os.environ['ALONG_LLM_URL']='http://localhost/v1'
            self.assertEqual(backend(),'compatible')

    def test_metadata(self):
        menu=AcpCatalog.from_session(session()).menu()
        self.assertEqual(menu['defaultModel'],'acp:route-A')
        self.assertEqual([g['name'] for g in menu['models']],['Local A','Local B'])
        self.assertNotIn('private',json.dumps(menu))
        self.assertNotIn('acp:route-B',menu['efforts'])
        self.assertEqual(menu['efforts']['acp:route-A'],[['high','High'],['low','Low']])
        with self.assertRaises(GatewayError):
            AcpCatalog.from_session({})

    async def test_discovery_and_lazy_effort(self):
        t=Teacher('dsh')
        t.start=AsyncMock()
        t.cwd='/tmp'
        t.call=AsyncMock(side_effect=[({'sessionId':'first'},''),({},''),(session(),''),({},''),
                                      (session(),''),(session('route-B'),''),({},'')])
        with patch('app.magpie.Catalog.read',side_effect=AssertionError):
            catalog=await t.models()
            self.assertEqual(len(catalog.entries),2)
            self.assertIs(catalog,await t.models())
            result=await t.levels('acp:route-B')
            self.assertEqual(result['default'],'high')
            self.assertEqual(result,await t.levels('acp:route-B'))
        self.assertEqual(t.call.await_count,7)
        self.assertNotIn('session/prompt',[call.args[0] for call in t.call.await_args_list])

    async def test_opaque_routing(self):
        t=Teacher('dsh')
        t.start=AsyncMock()
        t.cwd='/tmp'
        t.catalog=AcpCatalog.from_session(session())
        t.call=AsyncMock(side_effect=[(session(),''),(session('route-B'),''),({},''),
            ({'stopReason':'end_turn'},'{"say":[["Hello!","你好！"]],"tip":null}'),({},'')])
        await t.run({'text':'Hi','model':'acp:route-B','effort':'low'})
        values=[call.args[1]['value'] for call in t.call.await_args_list if call.args[0]=='session/set_config_option']
        self.assertEqual(values,['route-B','low'])
        with self.assertRaises(TeacherError):
            await t.run({'text':'Hi','model':'retired'})
        self.assertEqual(t.call.await_count,5)
