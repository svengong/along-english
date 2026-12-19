"""Single classroom, per-document optimistic updates. A deleted row keeps its revision."""
from contextlib import closing
import json
from pathlib import Path
import re
import sqlite3

ID = re.compile(r'[a-zA-Z0-9_-]{8,80}')
PRACTICE_FLAGS = ('share', 'sharePhones')


def require(ok):
    if not ok:
        raise ValueError('shared data')


def string(value):
    require(isinstance(value, str))


def selection(value):
    require(isinstance(value, dict))
    for name, low, high in [('profile', 0, 2), ('topic', 0, 199), ('source', -1, 10000)]:
        require(type(value[name]) is int and low <= value[name] <= high)
    require(isinstance(value['focus'], bool))


def validate(key, value):
    if key == 'prefs':
        require(isinstance(value, dict))
        for field in ['zh','auto','headphones','save']:
            require(isinstance(value[field], bool))
        for field in PRACTICE_FLAGS:
            require(isinstance(value.get(field, True), bool))
        for field in ['voice','model','effort']:
            string(value[field])
            require(len(value[field]) <= 1024)
        for field in ['mode','level']:
            require(type(value[field]) is int and value[field] in range(3))
        require(value['delay'] in (600,900,1500,2200) and type(value['speed']) in (int,float)
                and value['speed'] in (0.8,1,1.2))
        require(set(value).difference(PRACTICE_FLAGS) == {'mode','level','speed','zh','delay','save','auto','headphones','voice','model','effort'})
        return
    if key == 'context':
        selection(value['selection'])
        require(isinstance(value['files'], list))
        for item in value['files']:
            string(item['name'])
            string(item['text'])
            require(0 < len(item['text'].strip()) <= 150000 and '\0' not in item['text'])
        require(value['selection']['source'] <= len(value['files']))
        return
    require(key.startswith('lesson:') and ID.fullmatch(key[7:]))
    if value is None:
        return
    require(value['id'] == key[7:] and type(value['created']) is int)
    string(value['title'])
    string(value.get('sourceKey',''))
    selection(value['selection'])
    require(isinstance(value['turns'], list) and value['turns'])
    for turn in value['turns']:
        require(ID.fullmatch(turn['id']))
        string(turn['you'])
        require(isinstance(turn['say'], list) and type(turn['heard']) is int and turn['heard'] == len(turn['say']))
        for pair in turn['say']:
            require(isinstance(pair,list) and len(pair)==2 and all(isinstance(v,str) for v in pair))
        tip = turn.get('tip')
        if tip is not None:
            require(isinstance(tip,list) and len(tip)==4 and all(isinstance(v,str) for v in tip))
        string(turn.get('source',''))


def sync(path: Path, data):
    after = data.get('after', 0)
    require(type(after) is int and 0 <= after < 2**53)
    change = data.get('change')
    if change is not None:
        key, base, value = change['key'], change['base'], change['value']
        string(key)
        require(type(base) is int and base >= 0)
        validate(key, value)
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    with closing(sqlite3.connect(path)) as db, db:
        db.execute('CREATE TABLE IF NOT EXISTS docs (rev INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, payload TEXT)')
        db.execute('BEGIN IMMEDIATE' if change else 'BEGIN')
        conflict = None
        ack = None
        if change:
            row = db.execute('SELECT rev,payload FROM docs WHERE name=?',(key,)).fetchone()
            rev = row[0] if row else 0
            if key == 'prefs':
                # An older tab can still change speed without resetting the new switches.
                previous = json.loads(row[1]) if row else {}
                value = value.copy()
                for flag in PRACTICE_FLAGS:
                    value.setdefault(flag, previous.get(flag, True))
            payload = json.dumps(value, separators=(',',':'), ensure_ascii=False, allow_nan=False)
            if row and row[1] == payload:
                ack = rev  # retry after a lost acknowledgement
            elif rev != base:
                conflict = dict(key=key,rev=rev,value=json.loads(row[1]) if row else None)
            else:
                ack = db.execute('INSERT OR REPLACE INTO docs(name,payload) VALUES(?,?)',(key,payload)).lastrowid
        latest = db.execute('SELECT coalesce(max(rev),0) FROM docs').fetchone()[0]
        rows = db.execute('SELECT rev,name,payload FROM docs WHERE rev>? ORDER BY rev',(after,))
        updates = [dict(rev=r,key=k,value=json.loads(v)) for r,k,v in rows if r!=ack]
        return dict(after=latest, updates=updates, ack=ack, conflict=conflict)
