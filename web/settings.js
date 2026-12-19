let draft;
const panel=$('body');
function reading(m){
  if(!m)return '';
  const section=(title,text)=>text.length?'<h4>'+escaped(title)+'</h4><p>'+wordHTML(text.join('\n'))+'</p>':'';
  return '<div class="reading">'+section('共同背景',m.lib.facts)+section(m.part.name,m.part.facts)+
    section('术语',m.terms.map(pair=>pair.join(' · ')))+
    section('资料中的表达与问题',['opening','phrase','follow'].map(key=>m.part[key]||m.lib[key]).filter(Boolean).map(pair=>pair.join('　')))+'</div>';
}
function viewMaterial(){
  const m=material(selection);
  if(!m)return;
  show(m.lib.name,reading(m)+'<div class="actions"><button id="change">换个话题</button><button class="primary" data-continue>回到练习</button></div>');
  $('change').onclick=openSettings;
}
let sceneTask=null;
function cancelSceneTask(){
  if(!sceneTask)return;
  const task=sceneTask;sceneTask=null;
  task.ctrl.abort();
  if(task.id)api('cancel',{id:task.id}).catch(()=>{});
}
function openSettings(){
  draft={...(sharedSelection||selection)};
  if(!getLibrary(draft.source))draft.source=-1;
  settings();
}
function settings(){
  const m=material(draft),p=sceneProfile(draft);
  const list=profiles.map((v,i)=>'<button data-profile="'+i+'" aria-pressed="'+(!m&&i===draft.profile)+'"><b>'+v.title+'</b><small>'+v.role+'</small></button>').join('');
  const custom=sources.map(({lib},i)=>'<button data-scene="'+(i+1)+'" aria-pressed="'+(draft.source===i+1)+'"><b>'+escaped(lib.name)+'</b><small>'+lib.topics.length+' 个话题 · '+escaped(lib.role||'自建场景')+'</small></button>').join('');
  const question=m&&draft.focus?m.opening:p.opening;
  const topics=m?'<label class="field">话题<select id="topicSelect">'+m.lib.topics.map((t,i)=>'<option value="'+i+'" '+(i===draft.topic?'selected':'')+'>'+escaped(t.name)+'</option>').join('')+'</select></label>'+
    '<div class="toggle"><button id="focus" aria-pressed="'+draft.focus+'">围绕话题练习</button><button id="reference" aria-pressed="'+!draft.focus+'">仅作参考</button></div>':'';
  const library=m?'<details class="topicKnowledge"><summary>'+icon('book')+'知识库 · '+m.terms.length+' 个术语</summary>'+reading(m)+'</details>':'';
  const content='<div class="sceneDetail"><div class="pair"><h3>'+escaped(p.title)+'</h3>'+
    (draft.source>0?'<button id="edit">编辑场景</button>':'')+'</div><p class="roles">我 · '+escaped(p.me)+'　 /　 June · '+escaped(p.role)+'</p>'+
    '<p class="sceneGoal">'+escaped(p.goal)+'</p>'+topics+
    '<div class="preview"><small>示例开场</small><div class="en" lang="en">'+wordHTML(question[0])+'</div><div>'+escaped(question[1])+'</div></div>'+
    library+'<p class="quiet">'+(m?(prefs.share?'老师可参考本话题的相关片段。':'老师不会收到新的资料片段。')+'可在「设置 → 练习与数据」中更改。':'也可以添加资料，把自己的项目或日常经历变成独立场景。')+'</p></div>';
  const nav='<nav class="sceneList" aria-label="选择场景"><div class="groupName">内置场景</div>'+list+
    (custom?'<div class="groupName">我的场景</div>'+custom:'')+
    '<div class="groupName">示例资料</div><button id="demo" aria-pressed="'+(draft.source===0)+'">订单平台 · 示例</button></nav>';
  const already=modal.open&&modal.classList.contains('libraryPanel');
  const prev=already?document.activeElement:null;
  if(!already){
    show('场景与知识库','<div class="sceneGrid">'+nav+content+'</div><div class="paneFoot"><button id="import">＋ 添加资料</button><button class="primary" id="apply">开始新练习 '+icon('arrow')+'</button></div>');
    modal.className='panel libraryPanel';
  }else{
    panel.querySelector('.sceneDetail').outerHTML=content;
    for(const b of panel.querySelectorAll('.sceneList button')){
      const isSelected=b.id==='demo'?draft.source===0:'scene' in b.dataset?draft.source===+b.dataset.scene:!m&&draft.profile===+b.dataset.profile;
      b.setAttribute('aria-pressed',isSelected);
    }
    if(prev?.id)$(prev.id)?.focus({preventScroll:true});
  }
  const selected=panel.querySelector('.sceneList [aria-pressed=true]');
  selected?.scrollIntoView({block:'nearest',inline:'nearest'});
  for(const button of panel.querySelectorAll('.sceneList button'))button.onclick=()=>{
    if(button.getAttribute('aria-pressed')==='true')return;
    const d=button.dataset;
    draft={profile:'profile'in d?+d.profile:button.id==='demo'?2:0,
      source:'profile'in d?-1:button.id==='demo'?0:+d.scene,topic:0,focus:true};
    settings();
  };
  if(m){
    $('topicSelect').onchange=e=>{draft.topic=+e.target.value;settings()};
    $('focus').onclick=()=>{draft.focus=true;settings()};
    $('reference').onclick=()=>{draft.focus=false;settings()};
    if($('edit'))$('edit').onclick=()=>editor(draft.source);
  }
  $('import').onclick=()=>editor();
  $('apply').onclick=()=>{selection={...draft};saveSettings();selectLesson()};
}
function editor(id=0){
  const old=sources[id-1];
  show(old?'编辑场景':'添加资料','<div class="paneScroll">'+
    '<div class="blockTitle"><label id="editorLabel" for="markdown">粘贴资料</label><button id="fill">填入示例</button></div>'+
    '<textarea id="markdown" spellcheck="false" placeholder="粘贴项目背景、目录树、Mac 工程路径或公开网页链接…"></textarea>'+
    '<section id="codeScope" hidden><label><input type="checkbox" id="useCode" checked>分析工程源码与测试</label>'+
    '<details><summary id="fileCount"></summary><pre id="fileList"></pre></details></section>'+
    '<div id="result" role="status" class="quiet"></div>'+
    '<div class="pair"><button id="prevSource">返回原文</button><button id="manual">直接编辑模板</button></div>'+
    '<p class="quiet" id="privacy"></p>'+
    (old?'<button class="remove" id="remove">移除这个场景</button>':'')+'</div>'+
    '<div class="paneFoot"><button id="backSettings">返回</button><button id="generate" class="primary">生成场景</button>'+
    '<button id="save" class="primary">保存场景</button></div>');
  modal.className='panel sceneEditor';
  const box=$('markdown'),result=$('result'),generate=$('generate'),save=$('save');
  let stage=old?'edit':'paste',original='',prepared='',parsed=null,project=null,report=null;
  const useCode=$('useCode'),scope=$('codeScope');
  const provider=service.compatible?'兼容接口':'DSH ACP';
  let model=prefs.model,effort=prefs.effort;
  const locator=()=>stage==='paste'&&!box.value.trim().includes('\n')&&/^(https?:\/\/|\/|~\/)/i.test(box.value.trim());
  function inspect(){
    const text=box.value.trim(),edit=stage==='edit',fetchSource=locator();
    const template=/^# .+/m.test(text)&&/^## .+/m.test(text);
    const preview=stage==='preview'&&project,review=edit&&report,analyze=preview&&useCode.checked;
    scope.hidden=!(preview||review);
    useCode.parentElement.hidden=!preview;
    useCode.disabled=false;
    if(preview||review){
      const files=(preview||review).files;
      $('fileCount').textContent=preview?'查看可读范围 · '+files.length+' 个文件':
        '已发送 '+files.length+' / '+review.total+' 个文件的内容，其中 '+review.full+' 个为全文';
      if(scope.dataset.stage!==stage)$('fileList').textContent=files.join('\n');
    }
    scope.dataset.stage=stage;
    parsed=null;
    $('editorLabel').textContent=edit?'场景模板 · 可修改':preview?'确认工程背景 · 可补充练习重点':stage==='preview'?'确认发给模型的内容':'粘贴资料';
    $('fill').hidden=stage!=='paste';$('manual').hidden=edit||fetchSource;
    $('prevSource').hidden=stage==='paste'||!original;
    $('prevSource').textContent=edit&&prepared?'返回资料预览':'返回原文';
    generate.hidden=edit;save.hidden=!edit&&(!template||!!preview);
    generate.disabled=!text||(!fetchSource&&!model)||text.length>(fetchSource?4096:24000);
    generate.textContent=fetchSource?'读取并预览':analyze?'确认分析源码':stage==='preview'?'确认并生成':'生成场景';
    $('privacy').textContent=edit?'保存后会同步到共享课堂。'+(old&&selection.source===id?'修改当前场景会重置本次练习。':'每个场景有独立的知识库和话题。'):
      fetchSource?'先在课堂 Mac 预览，不发送给模型。工程路径仅限本机读取，预览后可选择分析代码。':
      !model?'等待模型列表。若加载失败，请在设置中选择模型，或直接编辑模板。':
      analyze?'将通过 '+provider+' 向 '+modelLabel(model)+' 发送上方文字、文件索引和源码。小项目可能发送全部列出的文件，大项目按需检索。云端模型会收到这些内容，敏感信息过滤可能有遗漏。取消勾选可仅发送上方文字。':
      '点击生成会通过 '+provider+' 将上方内容发给 '+modelLabel(model)+'。请移除敏感信息。只有确认保存的场景会同步到课堂。';
    result.textContent=fetchSource?'支持 Mac 绝对路径、~/ 开头的路径或单个公开网页链接。':
      text.length>24000?'资料较长，请缩短到 24000 字以内，或直接使用已有模板。':analyze?'模型会根据实现和业务逻辑，自主归纳适合聊天的场景和话题。':stage==='preview'?'已提取 '+text.length+' 字，最多保留 24000 字。可以删改后再生成。':'自动整理场景角色、背景知识、话题和双语例句。';
    if(edit||(template&&!preview)){
      try{
        parsed=parseLibrary(box.value,old?.name||'我的场景');
        result.textContent=parsed.name+' · '+parsed.topics.length+' 个话题 · '+parsed.topics.slice(0,3).map(t=>t.name).join(' / ');
      }catch(e){result.textContent=e.message}
      save.disabled=!parsed;
    }
  }
  function change(next,text){stage=next;box.value=text;box.scrollTop=0;inspect();box.focus()}
  useCode.onchange=inspect;
  box.value=old?.text||'';box.oninput=inspect;inspect();
  if(!model&&!old){
    api('models',{}).then(menu=>{
      if(!box.isConnected)return;
      Object.assign(service,menu);selectDefault(menu);
      model=prefs.model;effort=prefs.effort;
      if(!box.readOnly)inspect();
    }).catch(e=>{if(box.isConnected&&!box.readOnly)result.textContent=e.message});
  }
  $('fill').onclick=()=>change('paste','我们正在为一个咖啡连锁品牌开发点单系统。客户临时提出会员折扣需求，计划周五上线，团队还需要两天测试。想练习英文需求沟通和排期协商。');
  $('manual').onclick=()=>{
    original=box.value;
    change('edit',box.value.trim()||exampleText);
  };
  $('prevSource').onclick=()=>{if(stage==='edit'&&prepared)change('preview',prepared);else{prepared='';project=report=null;change('paste',original)}};
  $('backSettings').onclick=()=>{close();settings()};
  generate.onclick=async()=>{
    if(sceneTask){cancelSceneTask();box.readOnly=false;inspect();result.textContent='已取消，资料仍在。';return}
    const fetchSource=locator(),text=box.value.trim();
    if(stage==='paste')original=box.value;
    if(stage==='preview')prepared=box.value;
    const code=stage==='preview'&&project&&useCode.checked?
      {project:{path:original.trim(),digest:project.digest,allowCode:true}}:{};
    useCode.disabled=true;
    const task=sceneTask={ctrl:new AbortController(),id:fetchSource?null:nextId()};
    box.readOnly=true;generate.textContent='取消';save.hidden=true;
    for(const id of ['fill','prevSource','manual'])$(id).hidden=true;
    result.textContent=fetchSource?'正在读取资料…':code.project?'正在分析代码、追踪业务流程并生成话题，最多约 5 分钟…':'正在生成场景和双语话题…';
    try{
      const out=await api(fetchSource?'scene/source':'scene',fetchSource?{text}:
        {id:task.id,consent:true,text,model,effort,...code},false,task.ctrl);
      if(sceneTask!==task||!box.isConnected)return;
      box.readOnly=false;
      scope.querySelector('details').open=false;
      report=out.review||null;
      if(fetchSource){project=out.project||null;useCode.checked=true;prepared=out.text;change('preview',prepared)}
      else change('edit',out.markdown);
    }catch(e){
      if(sceneTask!==task||!box.isConnected)return;
      box.readOnly=false;inspect();result.textContent=e.message;
    }finally{if(sceneTask===task)sceneTask=null}
  };
  save.onclick=()=>{
    if(!parsed||sceneTask)return;
    const value={text:box.value,name:parsed.name.slice(0,120),lib:parsed};
    if(old)sources[id-1]=value;else id=sources.push(value);
    draft={profile:0,source:id,topic:0,focus:true};
    if(selection.source===id){
      selection={...draft};selectLesson();
    }
    saveSettings();settings();
  };
  if(old)$('remove').onclick=()=>{
    $('remove').textContent='确认从所有设备移除此场景？';
    $('remove').onclick=()=>{
      sources.splice(id-1,1);
      if(selection.source===id){selection={profile:0,source:-1,topic:0,focus:true};selectLesson()}
      else if(selection.source>id)selection.source--;
      draft={...selection};saveSettings();settings();
    };
  };
}
$('context').onclick=openSettings;
$('contextBar').onclick=viewMaterial;
$('brief').onclick=e=>{if(e.target.closest('#readSource'))viewMaterial()};
startClassroom();
