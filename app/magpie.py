"""One local Magpie model list for the browser and the private ACP profile."""
from dataclasses import dataclass
from .providers import GatewayError
import json
from urllib.request import build_opener, HTTPRedirectHandler, ProxyHandler

BASE_URL = 'http://127.0.0.1:3425/v1'
SPLASH_URL = 'http://127.0.0.1:8889/v1'
DEFAULT_MODEL = 'deepseek/deepseek-flash'
GROUPS = {'auto': '自动路由', 'deepseek': 'DeepSeek', 'splash': 'Splash', 'workbuddy': 'WorkBuddy'}


class LocalOnly(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


@dataclass(frozen=True)
class Catalog:
    entries: dict
    defaults: dict

    @classmethod
    def read(cls):
        try:
            client=build_opener(ProxyHandler({}),LocalOnly())
            with client.open(BASE_URL+'/models',timeout=3) as response:
                rows=json.loads(response.read(4_000_000))['data']
            splash={}
            if any(str(row.get('id','')).startswith('splash/') for row in rows):
                # Magpie can report reasoning=false for a capable Splash model.
                # Only enrich an existing exact match. Never add a direct route.
                try:
                    with client.open(SPLASH_URL+'/models',timeout=1) as response:
                        sources=json.loads(response.read(4_000_000))['data']
                    splash={'splash/'+m['id']:m['reasoning'] for m in sources
                            if isinstance(m.get('reasoning'),dict)}
                except (OSError,ValueError,TypeError,KeyError,AttributeError):
                    pass
            return cls.from_models(rows,splash)
        except (OSError,ValueError,TypeError,KeyError,AttributeError) as exc:
            raise GatewayError('无法读取本机 Magpie 模型列表，请确认网关已启动后刷新。') from exc

    @classmethod
    def from_models(cls, rows, splash=None):
        entries={}
        defaults={}
        for row in rows:
            key=row.get('id')
            if not isinstance(key,str) or not key or key in entries:
                continue
            if 'text' not in (row.get('modalities') or {}).get('input',['text']):
                continue
            source=(splash or {}).get(key,{})
            levels=source.get('efforts')
            if not isinstance(levels,list) or not levels:
                levels=[] if row.get('reasoning') is False else (
                    row.get('reasoning_levels') or [
                        item.get('effort') for item in row.get('supported_reasoning_levels') or []])
            efforts={'off' if level=='none' else level:level
                     for level in levels if isinstance(level,str) and level}
            if source.get('default') in efforts:
                defaults[key]=source['default']
            size=row.get('context_window') or row.get('context_length')
            item={'id':key,'name':row.get('display_name') or key,'input':['text'],
                  'contextWindow':size if isinstance(size,int) and size>0 else 32768}
            if efforts.keys()-{'off'}:
                item['reasoningEfforts']=efforts
            entries[key]=item
        if not entries:
            raise GatewayError('Magpie 还没有可选的文本模型，请在网关启用后刷新。')
        return cls(entries,defaults)

    def menu(self):
        groups={}
        efforts={}
        for key,item in self.entries.items():
            source=key.partition('/')[0] if '/' in key else 'Magpie'
            groups.setdefault(GROUPS.get(source,source),[]).append([key,item['name']])
            efforts[key]=[[level,level] for level in item.get('reasoningEfforts',{})]
        return {'models':[dict(name=name,items=items) for name,items in groups.items()],
                'efforts':efforts,'defaults':self.defaults,
                'defaultModel':DEFAULT_MODEL if DEFAULT_MODEL in self.entries else next(iter(self.entries))}

    def overlay(self):
        # This only changes the temporary classroom process. DSH owns its credential.
        provider=dict(displayName='Magpie',api='openai-completions',baseURL=BASE_URL,
                      apiKeyEnv='MAGPIE_GATEWAY_KEY',models=list(self.entries.values()))
        return '- id: llm-pi-ai\n  config: '+json.dumps({'providers':{'magpie':provider}})+'\n'
