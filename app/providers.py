"""Project ACP session options into a browser menu without exposing provider configuration."""
from dataclasses import dataclass, field
import os
from pathlib import Path


class GatewayError(Exception):
    pass


def backend():
    if os.getenv('ALONG_LLM_URL'):
        return 'compatible'
    mode = os.getenv('ALONG_BACKEND')
    if not mode:
        file = Path(os.getenv('ALONG_DATA_DIR',Path(__file__).resolve().parents[1]/'.along'))/'backend'
        mode = file.read_text().strip() if file.is_file() else 'dsh'
    if mode not in ('dsh','magpie'):
        raise SystemExit('ALONG_BACKEND 仅支持 dsh 或 magpie。')
    return mode


def options(frame):
    return {row['id']:row for row in frame.get('configOptions',[]) if isinstance(row,dict) and row.get('id')}


@dataclass
class AcpCatalog:
    entries: dict
    default: str
    efforts: dict = field(default_factory=dict)
    defaults: dict = field(default_factory=dict)

    @classmethod
    def from_session(cls,session):
        config=options(session)
        model=config.get('model',{})
        entries={}
        default=''
        for group in model.get('options',[]):
            if not isinstance(group,dict):
                continue
            grouped='options' in group
            label=(group.get('name') or group.get('group')) if grouped else 'DSH ACP'
            for item in group.get('options',[]) if grouped else [group]:
                if not isinstance(item,dict):
                    continue
                value=item.get('value')
                if not isinstance(value,str) or not 0<len(value)<=1020:
                    continue
                # ACP values are opaque. Namespace them to prevent collisions with legacy IDs.
                key='acp:'+value
                entries[key]={'value':value,'name':str(item.get('name') or value),'group':str(label or 'DSH ACP')}
                if value==model.get('currentValue'):
                    default=key
        if not entries:
            raise GatewayError('DSH ACP 没有返回模型，请在 Mac 上配置 ACP 供应商后刷新。')
        catalog=cls(entries,default)
        if default:
            catalog.record(default,config)
        return catalog

    def record(self,key,config):
        reasoning=config.get('reasoning_effort',{})
        self.efforts[key]=[[item['value'],str(item.get('name') or item['value'])]
            for item in reasoning.get('options',[]) if isinstance(item,dict)
            and isinstance(item.get('value'),str) and 0<len(item['value'])<=64]
        self.defaults[key]=reasoning.get('currentValue') or ''

    def menu(self):
        groups={}
        for key,item in self.entries.items():
            groups.setdefault(item['group'],[]).append([key,item['name']])
        return dict(models=[dict(name=name,items=items) for name,items in groups.items()],
                    efforts=self.efforts,defaults=self.defaults,defaultModel=self.default)
