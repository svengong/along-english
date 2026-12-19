// These examples also supply the fallback prompts for plain-text topics.
const profiles=[
 {title:'日常英语',role:'朋友',me:'自己',goal:'分享经历，练习自然接话',topic:'自由交流',
  opening:['How has your day been so far?','今天过得怎么样？'],
  phrase:["Here's what happened.","事情是这样的。"],
  follow:['How do you feel about it?','你对此有什么感受？'],
  hint:'先说发生了什么，再说自己的感受。'},
 {title:'商务英语',role:'客户代表',me:'项目负责人',goal:'说明影响，协商下一步',topic:'协商交付日期',
  opening:['Could you give me a quick update?','能简短说说最新进展吗？'],
  phrase:["I'd like to propose a change to the schedule.",'我想提议调整一下日程。'],
  follow:['How would that affect our team?','这对我们团队有什么影响？'],
  hint:'用 propose 提出建议，给对方留出商量的空间。'},
 {title:'软件开发英语',role:'技术负责人',me:'开发工程师',goal:'解释原因，讨论技术取舍',topic:'排查接口延迟',
  opening:['Could you walk me through the issue?','能给我讲讲这个问题吗？'],
  phrase:["Let's look at the logs first.",'我们先看一下日志吧。'],
  follow:['How would you test your hypothesis?','你会怎样验证自己的假设？'],
  hint:'把观察到的现象和猜测的原因分开说。'}
];
const exampleText="# 订单平台\n\n我们正在为连锁零售商试点一个订单平台。客户在新加坡，有 12 家门店。\n试点阶段只开放两家门店。其余门店的上线日期还没确定。\n\n## 试点延期\n原计划周五上线。验收时发现订单可能重复，团队建议推迟到下周二，等待客户同意。\n沟通时先说影响，再提出新的安排。不要把建议日期说成已经确认。\n提问：Can we still start the pilot on Friday? | 我们还能在周五开始试点吗？\n表达：Could we move the pilot to Tuesday? | 我们能把试点推迟到周二吗？\n追问：What would we gain by waiting until Tuesday? | 等到周二有什么好处？\n术语：pilot | 试点\n\n## 重复订单\n网络超时后客户端会重试。目前同一个请求可能生成两笔订单。\n团队正在评估幂等键方案，还没有决定键的有效期。\n提问：Why did the customer get two orders? | 客户为什么收到了两笔订单？\n表达：A retry can create a duplicate order. | 重试可能产生重复订单。\n追问：How would you prevent that from happening again? | 你会怎样避免这个问题再次发生？\n术语：idempotency key | 幂等键\n术语：retry | 重试\n";
function parseLibrary(text, fallback='未命名资料'){
  const clean=text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').trim();
  if(!clean||clean.includes('\0'))throw Error('请使用有内容的 UTF-8 Markdown 或纯文本文件。');
  if(clean.length>150000)throw Error('一份资料请控制在 15 万字以内，可按项目拆分。');
  const lib={name:fallback,facts:[],terms:[],topics:[]};
  let part=lib,hasTitle=false;
  const fields=new Map([['提问','opening'],['表达','phrase'],['追问','follow'],['术语','terms']]);
  for(const raw of clean.split('\n')){
    const line=raw.trim().replace(/^[-*]\s+/,'');
    if(!line)continue;
    if(/^#\s+/.test(line)&&!hasTitle&&part===lib){
      lib.name=line.slice(1).trim();hasTitle=true;continue;
    }
    if(/^##\s+/.test(line)){
      part={name:line.slice(2).trim(),terms:[],facts:[]};
      lib.topics.push(part);continue;
    }
    const role=part===lib&&line.match(/^(学员|老师|目标)\s*[:：]\s*(.+)$/);
    if(role){
      lib[{'学员':'me','老师':'role','目标':'goal'}[role[1]]]=role[2].slice(0,160);
      continue;
    }
    const field=line.match(/^(提问|表达|追问|术语)\s*[:：]\s*(.+?)\s*[|｜]\s*(.+)$/);
    if(field){
      const key=fields.get(field[1]),pair=[field[2].trim(),field[3].trim()];
      if(!/^[^\u3400-\u9fff]*[a-z]/i.test(pair[0])||!pair[1]||pair[0].length>360)
        throw Error('双语行请在竖线左边写简短英文，右边写中文。');
      if(key==='terms')part.terms.push(pair);
      else if(part[key])throw Error('同一话题只需要一条「'+field[1]+'」，可用 ## 增加新话题。');
      else part[key]=pair;
    }else part.facts.push(line);
  }
  if(!lib.topics.length){
    if(!lib.facts.length&&!lib.terms.length&&!lib.opening&&!lib.phrase&&!lib.follow)throw Error('请在标题下写一些背景资料。');
    lib.topics.push({name:lib.name,facts:[],terms:[]});
  }
  if(lib.topics.length>200)throw Error('话题超过 200 个，请拆成几份资料。');
  return lib;
}
const storageKey='along.contexts.1';
const example=parseLibrary(exampleText);
let sources=[],selection={profile:0,source:-1,topic:0,focus:true};
let persistOK=true;
function getLibrary(id){return id===0?example:id>0?sources[id-1]?.lib:null}
function saveSettings(){
  sharedSelection={...selection};
  saveShared('context',{selection,files:sources.map(({name,text})=>({name,text}))});
}
function escaped(s){return String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;')}
function material(s){
  const lib=getLibrary(s.source);
  if(!lib)return null;
  const part=lib.topics[s.topic]||lib.topics[0],profile=profiles[s.profile]||profiles[0];
  return {lib,part,terms:[...lib.terms,...part.terms],
    opening:part.opening||lib.opening||profile.opening,
    phrase:part.phrase||lib.phrase||profile.phrase,
    follow:part.follow||lib.follow||profile.follow};
}

function sceneProfile(s){
  const base=profiles[s.profile]||profiles[0],lib=getLibrary(s.source);
  if(!lib)return base;
  return {...base,title:lib.name,me:lib.me||base.me,role:lib.role||base.role,goal:lib.goal||'围绕所选话题练习英文表达'};
}
