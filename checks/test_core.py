"""Offline contract checks for the teacher, privacy gates and response parser."""
import unittest
from app.providers import AcpCatalog
from unittest.mock import AsyncMock,patch
from app.words import lookup
from app.teacher import Teacher,TeacherError,parse,prompt,english,rpc_error


class TeacherRoute(unittest.IsolatedAsyncioTestCase):
    async def test_no_extra_checks(self):
        teacher=Teacher()
        teacher.cwd='/tmp'
        config=[dict(id='model',currentValue='fast',options=[dict(value='fast',name='Fast')]),
                dict(id='reasoning_effort',currentValue='high')]
        teacher.catalog=AcpCatalog.from_session(dict(configOptions=config))
        teacher.call=AsyncMock(return_value=({'sessionId':'test','configOptions':config},''))
        await teacher.session('acp:fast','high')
        self.assertEqual(teacher.call.await_count,1)

    async def test_removed_model_does_not_fall_back(self):
        teacher=Teacher()
        teacher.catalog=AcpCatalog({},'')
        teacher.start=AsyncMock()
        with self.assertRaisesRegex(TeacherError,'DSH ACP'):
            await teacher.run({'model':'retired/local','text':'Hello'})
        teacher.start.assert_not_called()


class Words(unittest.TestCase):
    def test_local(self):
        with patch('app.words.urlopen',side_effect=AssertionError):
            self.assertIn('咖啡',lookup('Coffee')['meaning'])
            self.assertTrue(lookup('you’re')['ipa'])
            self.assertTrue(lookup('deployment')['us'])
            self.assertEqual(lookup('zzzzxxxxyyyy'),{})

    def test_single_word(self):
        for invalid in ('a sentence','a/b','a?b','你','a'*65,None):
            with self.assertRaises(ValueError):
                lookup(invalid,True)


class TutorContract(unittest.TestCase):
    def test_rpc_errors(self):
        for reason,status,hint in [
            ('Insufficient Balance',402,'余额不足'),
            ('invalid API key',503,'凭据'),
            ('rate limit',503,'频繁'),
            ('unknown',503,'session/prompt'),
        ]:
            error=rpc_error('session/prompt',{'code':-32603,'message':f'Internal error: turn failed: {reason} (request_id: private)'})
            self.assertEqual(error.status,status)
            self.assertIn(hint,str(error))
            self.assertNotIn('private',str(error))

    def test_bilingual(self):
        output=parse('''```json
{"say":[["That sounds great.","听起来很棒。"]],"tip":["表达","Could I get that to go?","可以外带吗？","这样说比较客气。"]}
```''')
        self.assertEqual(output['say'][0][1],'听起来很棒。')
        self.assertEqual(output['tip'][0],'表达')

    def test_invalid_replies(self):
        for raw in ['raw narrative','{}','{"say":[]}','{"say":[["中文","中文"]]}',
                    '{"say":[["Hello","English"]]}','{"say":[null]}','{"say":[["hi"]]}']:
            with self.assertRaises(TeacherError):
                parse(raw)

    def test_tip_optional(self):
        self.assertIsNone(parse('{"say":[["How are you?","你好吗？"]],"tip":["发音","Hi","你好","打分"]}')['tip'])

    def test_voice(self):
        for raw in ('',None,'One 中文','<b>Hi</b>','A'*401):
            self.assertFalse(english(raw))
        self.assertTrue(english("I'd like to try it."))

    def test_consent(self):
        for value in (None,False,1,'yes'):
            with self.assertRaises(ValueError):
                prompt({'context':'draft','share':value})
        self.assertIn('draft',prompt({'context':'draft','share':True}))

    def test_profiles(self):
        for profile in (0,1,2):
            self.assertIn('some context',prompt({'text':'some context','profile':profile}))
        for profile in (-1,3,False):
            with self.assertRaises(ValueError):
                prompt({'profile':profile})

if __name__=='__main__':unittest.main()
