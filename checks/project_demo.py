"""Opt-in end-to-end ACP test. Only sends generated example source to an explicitly selected ACP model."""
import asyncio
from pathlib import Path
import sys
import tempfile

from app.scenes import prepare
from app.server import BACKEND, analyze, teacher


async def main():
    if BACKEND!='dsh':
        raise SystemExit('Run without ALONG_LLM_URL to test native ACP.')
    try:
        catalog=await teacher.models()
        if len(sys.argv)!=2 or sys.argv[1] not in catalog.entries:
            print('Choose a trusted ACP model and pass its exact key as the only argument:')
            for key,item in catalog.entries.items():
                print(item['group'],item['name'],key)
            return
        model=sys.argv[1]
    finally:
        await teacher.close()
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)/'ParcelDesk'
        root.mkdir()
        (root/'README.md').write_text('A self-service parcel locker for commuters.')
        (root/'main.py').write_text('from shipping import issue\ndef checkout(parcel, now):\n    return issue(parcel, now)\n')
        (root/'shipping.py').write_text('from storage import expires\ndef issue(parcel, now):\n    return {"number":parcel.number, "collect_by": expires(parcel, now)}\n')
        (root/'storage.py').write_text('from datetime import timedelta\ndef expires(parcel, now):\n    hours = 7 if parcel.chilled else 53\n    return now + timedelta(hours=hours)\n')
        (root/'test_locker.py').write_text('def test_chilled(parcel, now):\n    parcel.chilled = True\n    assert checkout(parcel, now)["collect_by"] == now + timedelta(hours=7)\n')
        for i in range(4):
            (root/f'format_{i}.py').write_text('# legacy label formatter\n'*300)
        preview = await prepare(str(root),True)
        project = dict(path=str(root),digest=preview['project']['digest'],allowCode=True)
        result = await analyze(dict(consent=True,model=model,text=preview['text'],project=project))
        print(result['review'])
        print(result['markdown'])
        assert 'storage.py' in result['review']['files']
        assert '53' in result['markdown'] or 'fifty-three' in result['markdown'].lower()


if __name__=='__main__':
    asyncio.run(main())
