"""Build the bundled lookup table from ECDICT and ipa-dict, without runtime downloads."""
import csv
import hashlib
from pathlib import Path
import re
import sqlite3
import tempfile

ROOT = Path(__file__).resolve().parent
SOURCE = ROOT.parent / '.along' / 'dict'
DIGESTS = {
    'words.csv': 'd1ecbdf9ee2b920afb6f430ca6b6bb9f559588cf0dff86e04bd255f9390843cc',
    'us.txt': '2af6f154a5c363275f052d1f85acedef38ed185ca9745aa4314be77f6b70de67',
}


def build():
    for name, digest in DIGESTS.items():
        with (SOURCE / name).open('rb') as f:
            if hashlib.file_digest(f, 'sha256').hexdigest() != digest:
                raise ValueError(f'Unexpected input: {name}')
    with (SOURCE / 'us.txt').open(encoding='utf8') as f:
        ipa = dict(line.strip().split('\t',1) for line in f if '\t' in line)
    with tempfile.TemporaryDirectory(dir=ROOT/'data') as folder:
        path=Path(folder)/'words.db'
        db=sqlite3.connect(path)
        db.execute('CREATE TABLE words (word TEXT PRIMARY KEY, ipa TEXT, phonetic TEXT, meaning TEXT) WITHOUT ROWID')
        with (SOURCE/'words.csv').open(encoding='utf-8-sig',newline='') as f:
            for row in csv.DictReader(f):
                word=row['word'].lower()
                if not re.fullmatch("[a-z]+(?:[-'][a-z]+)*",word):
                    continue
                meaning=row['translation'].replace(r'\r','').replace(r'\n','\n').strip()
                sound=row['phonetic'].strip().translate(str.maketrans({"'":"ˈ",":":"ː","ә":"ə"}))
                db.execute('INSERT OR IGNORE INTO words VALUES (?,?,?,?)',
                           (word,ipa.pop(word,''),sound,meaning[:600]))
        db.executemany("INSERT OR IGNORE INTO words VALUES (?,?,'','')",ipa.items())
        db.commit()
        print(db.execute("SELECT count(*),sum(ipa!='' or phonetic!=''),sum(meaning!='') FROM words").fetchone())
        db.execute('VACUUM')
        db.close()
        path.replace(ROOT/'data'/'words.db')


if __name__=='__main__':
    build()
