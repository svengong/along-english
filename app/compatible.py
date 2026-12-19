"""Optional, operator-configured Chat Completions backend for standalone installs."""
import os
import asyncio
from urllib.parse import urlsplit

import aiohttp

from .project import Reader
from .scenes import parse_scene, scene_prompt
from .providers import AcpCatalog, GatewayError
from .teacher import TeacherError, InsufficientBalance, parse, prompt


class CompatibleTeacher:
    def __init__(self):
        self.base=os.environ['ALONG_LLM_URL'].rstrip('/')
        self.model=os.getenv('ALONG_MODEL','')
        self.key=os.getenv('ALONG_LLM_KEY','')
        self.catalog=None
        self.lock=asyncio.Lock()

    def read_catalog(self):
        url=urlsplit(self.base)
        if not self.model or url.scheme not in ('http','https') or not url.hostname or url.username or url.query or url.fragment:
            raise GatewayError('请在 Mac 配置 ALONG_LLM_URL 和 ALONG_MODEL。')
        return AcpCatalog({self.model:{'name':self.model,'group':'兼容接口'}},self.model,{self.model:[]})

    async def close(self):
        pass

    async def run(self,data=None, *, scene=False, project=None):
        if self.catalog is None:
            self.catalog=self.read_catalog()
        if data is None:
            return
        if data.get('model',self.model)!=self.model:
            raise TeacherError('模型已变更，请在设置里重新选择。')
        text=scene_prompt(data) if scene else prompt(data)
        body={'model':self.model,'messages':[],'stream':False}
        headers={'Authorization':'Bearer '+self.key} if self.key else {}
        async with self.lock:
            try:
                async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=90 if project else 50)) as client:
                    async def ask(message):
                        body['messages'].append({'role':'user','content':message})
                        async with client.post(self.base+'/chat/completions',json=body,headers=headers,allow_redirects=False) as res:
                            if res.status==402:
                                raise InsufficientBalance('模型账户余额不足。')
                            if res.status!=200:
                                raise TeacherError(f'模型服务返回 HTTP {res.status}，请检查 Mac 上的模型配置。')
                            answer=(await res.json())['choices'][0]['message']['content']
                            if not isinstance(answer,str):
                                raise TeacherError('模型没有返回可读内容。')
                        body['messages'].append({'role':'assistant','content':answer})
                        return answer

                    if project:
                        return await Reader(project).review(ask,data['text'],text)
                    answer=await ask(text)
                    return parse_scene(answer) if scene else parse(answer)
            except (aiohttp.ClientError,OSError,KeyError,IndexError,ValueError,TypeError) as e:
                raise TeacherError('连接模型失败，请检查 Mac 上的兼容接口和模型名称。') from e
