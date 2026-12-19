const prefKey='along.prefs.v1',archiveKey='along.lessons.v1';
function read(key,fallback){
  try{return JSON.parse(localStorage.getItem(key))??fallback}catch{return fallback}
}
function write(key,data){
  try{localStorage.setItem(key,JSON.stringify(data));return true}catch{return false}
}
const defaultModel='deepseek/deepseek-flash';
const prefs={mode:1,level:1,speed:1,zh:true,delay:900,save:false,auto:true,headphones:false,voice:'',
  model:defaultModel,effort:'high'};
// Keep the exact model ID when migrating the former ACP provider/model pair.
function normalizeModel(){
  if(!prefs.model?.startsWith('['))return;
  try{
    const [provider,id]=JSON.parse(prefs.model);
    if(provider==='deepseek-official')prefs.model='deepseek/'+id;
    if(provider==='magpie'||provider==='magpie-anthropic')prefs.model=id;
  }catch{}
}
const archive=[];
function storePrefs(){saveShared('prefs',prefs)}
function stash(){
  if(!keepLesson||!prefs.save||!lesson||!lesson.turns.length)return;
  const entry=JSON.parse(JSON.stringify(lesson));
  for(const t of entry.turns){
    if(t.heard<t.say.length){t.cut=true;t.tip=null;t.say=t.say.slice(0,t.heard)}
  }
  const snapshot=JSON.stringify(entry);
  if(snapshot===lessonSnapshot||remoteLessonChange==='deleted')return;
  if(remoteLessonChange==='edited'){
    lesson.id=entry.id=nextId();lesson.title=entry.title+=' · 本端副本';remoteLessonChange='';
    notice('其他设备已更新这次练习，本端修改保存为副本。');
  }
  lessonSnapshot=JSON.stringify(entry);
  const old=archive.findIndex(l=>l.id===lesson.id);
  if(old>=0)archive.splice(old,1);
  archive.unshift(entry);
  saveShared('lesson:'+entry.id,entry);
}
function signature(s){
  const lib=getLibrary(s.source);
  if(!lib)return '';
  const raw=JSON.stringify(lib);
  let hash=2166136261;
  for(let i=0;i<raw.length;i++)hash=Math.imul(hash^raw.charCodeAt(i),16777619);
  return lib.name+'-'+(hash>>>0);
}
function restoreSelection(l){
  let s={...l.selection,source:-1};
  if(l.sourceKey){
    const id=[example,...sources.map(o=>o.lib)].findIndex((_,source)=>signature({source})===l.sourceKey);
    if(id>=0)s.source=id;
  }
  return s;
}
function tokens(str){
  const normalized=str.toLowerCase();
  const t=normalized.match(/[a-z0-9_+.]{2,}/g)||[];
  for(const chunk of normalized.match(/[\u3400-\u9fff]+/g)||[]){
    for(let i=1;i<chunk.length;i++)t.push(chunk.slice(i-1,i+1));
  }
  return new Set(t.filter(x=>!['the','what','how','that','this','are','you','can','is','it','to','of','in','的','这个','那个','什么','怎么'].includes(x)));
}
// The disclosure dialog and retrieval use the exact same chapter boundaries.
function passages(s){
  const m=material(s);if(!m)return [];
  let rows=[];
  const roles=[['学员',m.lib.me],['老师',m.lib.role],['目标',m.lib.goal]].filter(([,v])=>v);
  if(roles.length)rows.push({type:'场景',text:roles.map(([k,v])=>k+'：'+v).join('，')});
  for(const part of [m.lib,m.part]){
    const prefix=part===m.lib?'背景':'话题';
    const blocks=[...part.facts,...part.terms.map(p=>p.join(' = '))];
    for(const [k,v] of [['opening','指定开场'],['phrase','参考表达'],['follow','可选追问']]){
      if(part[k])blocks.push(v+' '+part[k].join(' / '));
    }
    for(const block of blocks){
      for(let pos=0;pos<block.length;pos+=320)rows.push({type:prefix,text:block.slice(pos,pos+320)});
    }
  }
  return rows;
}
function references(s,query){
  if(!share||s.source<0)return '';
  const m=material(s);if(!m)return '';
  const terms=tokens(query),rows=passages(s);
  const keys=tokens(m.lib.name+' '+m.part.name);
  const match=set=>[...set].filter(t=>terms.has(t)).length;
  let hits=match(keys);
  rows.forEach((r,i)=>{
    const n=match(tokens(r.text));hits+=n;
    r.score=r.type==='场景'?100000:n*4+(r.type==='话题'?1:0)+(/^指定开场/.test(r.text)&&!query?10:0);
    r.order=i;
  });
  if(!s.focus&&!hits)return '';
  const chosen=rows.sort((a,b)=>b.score-a.score).slice(0,12);
  if(!chosen.some(x=>x.type==='背景')){
    const bg=rows.find(x=>x.type==='背景');if(bg)chosen.push(bg);
  }
  return [m.lib.name,m.part.name,...chosen.sort((a,b)=>a.order-b.order).map(r=>r.type+' '+r.text)].join('\n').slice(0,3400);
}
function recent(turns){
  const brief=t=>[t.you||'',t.say.slice(0,t.heard).map(p=>p[0]).join(' '),t.cut?'已中断':'',t.tip?.slice(0,2)||null];
  const recentTurns=turns.slice(-15).map(brief);
  if(turns.length<=15)return recentTurns;
  const first=turns.slice(0,-15);
  // Preserve early facts as learner statements, not invented summaries.
  const older=[...first.slice(0,3),...first.slice(3).slice(-36)].filter(t=>t.you).map(t=>t.you.slice(0,125));
  return [['早期发言',older],...recentTurns];
}
