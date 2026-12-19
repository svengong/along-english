"""Single-word dictionary. Only an explicit online lookup leaves the Mac."""
from contextlib import closing
from functools import lru_cache
import json
from pathlib import Path
import re
import sqlite3
from urllib.error import HTTPError
from urllib.parse import quote
from urllib.request import Request, urlopen

DB=Path(__file__).resolve().parent/'data'/'words.db'
COURSE=json.loads(DB.with_name('course_words.json').read_text(encoding='utf8'))


def lookup(word, online=False):
    if not isinstance(word,str) or len(word)>64 or not re.fullmatch("[A-Za-z]+(?:['’-][A-Za-z]+)*",word):
        raise ValueError('word')
    key=word.lower().replace('’',"'")
    return remote(key) if online is True else local(key)


@lru_cache(maxsize=512)
def local(key):
    if not DB.is_file():
        return {}
    with closing(sqlite3.connect(DB.as_uri()+'?mode=ro',uri=True)) as db:
        def find(word):
            return db.execute('SELECT ipa,phonetic,meaning FROM words WHERE word=?',(word,)).fetchone()
        ipa,phonetic,meaning=find(key) or ('','','')
        if not meaning and key.endswith("'s"):
            base=find(key[:-2])
            if base and base[2]:
                meaning=key[:-2]+' · '+base[2]
    if key in COURSE:
        custom,meaning=COURSE[key]
        ipa=custom or ipa
    if not ipa and not phonetic and not meaning:
        return {}
    return {'ipa':ipa or (f'/{phonetic}/' if phonetic else ''), 'us':bool(ipa),'meaning':meaning}


@lru_cache(maxsize=128)
def remote(key):
    url='https://api.dictionaryapi.dev/api/v2/entries/en/'+quote(key,safe='')
    try:
        with urlopen(Request(url,headers={"User-Agent":"Along/1.0 (English learning app)","Accept":"application/json"}),timeout=5) as res:
            entries=json.loads(res.read(750000))
        sounds=[]
        meaning=''
        for entry in entries:
            for text in [entry.get('phonetic'),*(p.get('text') for p in entry.get('phonetics',[]))]:
                if text and text not in sounds:
                    sounds.append(text)
            for sense in entry.get('meanings',[]):
                definitions=sense.get('definitions',[])
                if definitions and not meaning:
                    meaning=definitions[0]['definition']
        return {'ipa':'  '.join(sounds[:3]),'meaning':meaning[:500]}
    except HTTPError as e:
        if e.code==404:
            return {}
        raise ConnectionError from e
    except (ValueError,KeyError,TypeError,AttributeError) as e:
        raise ConnectionError from e
