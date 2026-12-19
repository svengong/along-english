import tempfile
import unittest
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
from app.shared import sync


class Shared(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.db = Path(temp.name) / 'classroom.sqlite3'
        self.selection = dict(source=-1, profile=0, topic=0, focus=True)

    def write(self, key, base, value):
        return sync(self.db, dict(change=dict(key=key,base=base,value=value)))

    def test_practice_settings_across_versions(self):
        old = dict(mode=1,level=1,speed=1,zh=True,delay=900,save=False,auto=True,
                   headphones=False,voice='',model='',effort='')
        rev = self.write('prefs',0,old)['ack']
        self.assertEqual(sync(self.db,{})['updates'][0]['value'],dict(old,share=True,sharePhones=True))
        rev = self.write('prefs',rev,dict(old,share=False,sharePhones=False))['ack']
        rev = self.write('prefs',rev,dict(old,speed=0.8))['ack']
        self.assertEqual(sync(self.db,{})['updates'][0]['value'],dict(old,speed=0.8,share=False,sharePhones=False))
        for invalid in [dict(share=1),dict(sharePhones='false'),dict(extra=True)]:
            with self.assertRaises(ValueError):
                self.write('prefs',rev,dict(old,**invalid))

    def test_simultaneous_contexts(self):
        def save(name):
            return self.write('context',0,dict(selection=self.selection,files=[dict(name=name,text=name)]))
        with ThreadPoolExecutor(2) as pool:
            results=list(pool.map(save, ['a','b']))
        self.assertEqual(sum(bool(r['ack']) for r in results),1)
        latest=sync(self.db,{})['updates'][0]
        self.assertIn(latest,[r['conflict'] for r in results])
        self.assertFalse(sync(self.db,dict(after=latest['rev']))['updates'])

    def test_delete_and_stale_write(self):
        item=dict(id='abcdefgh',created=1,title='ok',selection=self.selection,
                  turns=[dict(id='testturn',you='Hi',heard=0,say=[])])
        key='lesson:'+item['id']
        ack=self.write(key,0,item)['ack']
        self.assertEqual(self.write(key,0,item)['ack'],ack)
        self.write(key,ack,None)
        self.assertIsNone(self.write(key,ack,item)['conflict']['value'])
        self.assertIsNone(sync(self.db,{})['updates'][0]['value'])
        item['turns'][0]['id']='<invalid>'
        with self.assertRaises(ValueError):
            self.write(key,ack,item)
