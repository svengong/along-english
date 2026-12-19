const $=id=>document.getElementById(id);
const icon=id=>'<svg aria-hidden="true"><use href="#'+id+'"/></svg>';
const avatar='<svg class="avatar" viewBox="0 0 40 40" aria-hidden="true"><rect width="40" height="40" fill="#f3d399"/><circle cx="24" cy="8" r="7" fill="#473a32"/><path fill="#473a32" d="M5 32Q3 6 20 7t14 25Z"/><path fill="#cc613c" d="M3 41Q6 29 20 29t17 12"/><path fill="#eeb087" d="M17 26v6q4 5 7 0v-7"/><path fill="#ffd2a9" d="M11 17q10-2 13-7l7 9q0 12-10 12T11 17"/><path d="M19 25q3 3 6-1" stroke="#964321" fill="none"/><g fill="none" stroke="#563b27"><circle cx="17" cy="19" r="4"/><circle cx="27" cy="19" r="4"/><path d="M21 19h2"/></g><circle cx="17" cy="19" r="1"/><circle cx="27" cy="19" r="1"/></svg>';
const feed=$('feed'),modal=$('dialog'),mic=new Microphone(),speaker=new Playback();
let lesson=null,active=null,replying=null,share=false,approved=false,sharePhones=false,keepLesson=false,
    follow=true,practiceTarget=null,failed=null,requestVersion=0,flash='',flashTimer,service={},polling=false;
const recordings=new Map(),noteNodes=new Map();
let ownAudio,candidate=null,resumePoint=null;
async function checkService(){
  const res=await fetch('/api/status',{cache:'no-store',signal:AbortSignal.timeout(4000)});
  if(!res.ok)throw Error('课堂服务断开');
  const updated=await res.json();
  selectDefault(updated);
  service=updated;draw();
}
async function api(path,data,blob=false,controller){
  if(!service.token)await checkService();
  const binary=data instanceof Int16Array;
  const payload=binary?data:JSON.stringify(data);
  const send=()=>fetch('/api/'+path,{method:'POST',headers:{'X-Along':service.token,
    'Content-Type':binary?'application/octet-stream':'application/json'},
    body:payload,keepalive:path==='sync'&&payload.length<15000,signal:controller?.signal||AbortSignal.timeout(path==='sync'?8000:70000)});
  let r=await send();if(r.status===403){await checkService();r=await send()}
  if(!r.ok){
    const error=Error((await r.json()).error||'课堂服务连接失败');
    error.status=r.status;
    throw error;
  }
  return blob?r.blob():r.json();
}
function notice(text){
  flash=text;clearTimeout(flashTimer);draw();
  if(text)flashTimer=setTimeout(()=>{flash='';draw()},6500);
}
function scrollEnd(){follow=true;feed.scrollTop=feed.scrollHeight;$('latest').hidden=true}
feed.onscroll=()=>{follow=feed.scrollHeight-feed.scrollTop-feed.clientHeight<48;$('latest').hidden=follow};
$('latest').onclick=scrollEnd;
function draw(){
  const speaking=mic.on&&mic.speaking,live=canListen();
  $('phone').hidden=!service.phone;
  const action=!live?'如何开启实时收音':mic.starting?'正在打开麦克风…':mic.on?'暂停收音':lesson?.turns.length?'继续语音对话':'开始语音对话';
  const label=!live?(window.isSecureContext?'当前浏览器不支持':'需用 HTTPS 访问'):mic.on?(mic.blocked?'外放保护 · 暂停识别':practiceTarget!==null?'跟读中 · 等你开口':speaking?'正在听…':prefs.auto?'正在听 · 直接开口即可':'按键说话模式'):'麦克风已关闭';
  $('next').innerHTML='<span class="round">'+icon(mic.on?'stop':'mic')+'</span><span><small>'+label+'</small>'+action+'</span>';
  $('next').classList.toggle('live',mic.on);
  $('pass').hidden=!mic.on||(!speaking&&prefs.auto);
  $('pass').textContent=prefs.auto?'说完了':mic.manual?'发送':'点此说话';
  const hint=!prefs.auto?'点击「点此说话」，再点一次发送':prefs.headphones?'耳机模式 · 说话即可打断老师':'外放模式 · 老师说完自动收音';
  const playback=mic.on&&mic.blocked?'June 正在说英语 · 按空格或点「打断」接话':'June 正在说英语';
  const busy=speaker.busy||active||candidate||practiceTarget!==null;
  const canContinue=!busy&&lesson?.turns.at(-1)?.cut;
  const listening=candidate?.kind==='audio'?'正在读取录音…':candidate?.kind==='asr'?'正在 Mac 上转写…':candidate?'正在听你说…':'';
  $('status').textContent=flash||listening||(active?(Date.now()-active.since>3500?'June 还在组织回答，可以取消':'June 正在思考…'):speaker.busy?(speaker.paused?'已暂停':playback):failed?failed.message:practiceTarget!==null?'跟读练习 · 不会发送给老师':canContinue?'回答已中断，可以接着听或直接提问':mic.on?(mic.blocked?'即将恢复收音…':hint):live?'按麦克风开始，也可以用键盘输入':'点麦克风查看设置，也可上传录音或打字');
  if(failed&&!active&&!candidate)$('status').insertAdjacentHTML('beforeend',' <button id="retry">重试</button>');
  $('answerTools').hidden=!busy&&!canContinue;
  $('continueAnswer').hidden=!canContinue;
  $('cut').hidden=!busy;
  $('playpause').hidden=!speaker.busy||!!candidate;
  $('playpause').textContent=speaker.paused?'继续播放':'暂停播放';
  $('cut').textContent=practiceTarget!==null?'退出跟读':speaker.busy?'打断':'取消';
  $('partial').textContent=mic.partial||(practiceTarget!==null?noteFor(lesson.turns[practiceTarget])[0]:'');$('partial').hidden=!$('partial').textContent;
  $('foot').textContent=syncWarning||(service.offline?'服务未连接 · 正在重连':!service.token?'正在连接课堂…':
    (outbox.size?'待同步 · ':'')+
    (service.asr==='ready'?'Mac 转写':service.asr==='loading'?'语音模型加载中':service.asr_error||'识别不可用')+' · '+
    teacherLabel()+
    (share?' · 资料已授权':' · 资料不发给老师'));
  $('speed').textContent=prefs.speed.toFixed(1)+'×';
  $('translation').setAttribute('aria-pressed',prefs.zh);
  document.body.classList.toggle('nozh',!prefs.zh);
}
function stopMine(){if(ownAudio){ownAudio.pause();ownAudio=null}}
function interrupt(){
  closeLookup(false);
  if(candidate){
    candidate.ctrl.abort();candidate=null;
    if(mic.speaking||mic.manual){mic.manual=false;mic.reset()}
  }
  requestVersion++;
  if(active){
    const a=active;active=null;a.ctrl.abort();
    if(a.buffered)resumePoint=a.buffered;
    a.turn.cut=true;stash();render();
    if(!a.ready)api('cancel',{id:a.id}).catch(()=>{});
  }
  speaker.cancel();stopMine();
  if(replying){
    const t=replying.turn;
    // Unplayed lines are page-local. History, exports and new questions see only shown lines.
    resumePoint={...replying,say:t.say,tip:t.tip};
    if(t.heard<t.say.length)t.tip=null;
    t.cut=true;
    t.say=t.say.slice(0,t.heard);
    replying=null;stash();render();
  }
  draw();
}
function stop(){interrupt();mic.stop();practiceTarget=null;failed=null;draw()}
function close(){
  closeLookup(false);
  cancelSceneTask();
  if(modal.open)modal.close();
  modal.className='';$('body').replaceChildren();
  $('side').classList.remove('visible');
}
function show(title,html){
  stop();close();modal.className='';$('title').textContent=title;$('body').innerHTML=html;
  modal.showModal();modal.scrollTop=0;
}
function pairHTML(pair,attr){
  return '<div class="sentence" '+attr+'><span class="en" lang="en">'+wordHTML(pair[0])+
    '<button class="playLine" aria-label="听整句" title="听整句">'+icon('audio')+'</button></span><span class="zh">'+escaped(pair[1])+'</span></div>';
}
function coachingPair(t){
  const phrase=t.tip.slice(1,3);
  return t.coached?['You could say, “'+phrase[0]+'”','可以这样说：“'+phrase[1]+'”']:phrase;
}
function entry(t,k){
  const user=t.you?'<div class="mine"><small>我'+(recordings.has(t.id)?'<button data-own="'+t.id+'">原声</button>':'')+
    (k===lesson.turns.length-1?'<button data-edit="'+k+'">更正</button>':'')+'</small>'+wordHTML(t.you)+'</div>':'';
  const intro=t.heard?'<div class="profile">'+avatar+'June <button data-replay="'+k+'">'+icon('audio')+'重听</button></div>':'';
  const lines=t.say.slice(0,t.heard).map((p,i)=>pairHTML(p,'data-say="'+k+'-'+i+'"')).join('');
  const coaching=t.tip&&t.heard>=t.say.length?'<details class="coach" '+(t.coached?'open':'')+'><summary>'+escaped(t.tip[0])+'建议</summary>'+pairHTML(coachingPair(t),'data-tip="'+k+'"')+'<div class="explain">'+wordHTML(t.tip[3])+'</div></details>':'';
  return user+'<div class="turn" data-turn="'+k+'">'+intro+'<div class="speech">'+lines+'</div>'+coaching+
    (t.cut?'<div class="stale">已打断</div>':'')+(t.source?'<button class="source" data-cite="'+k+'">'+icon('book')+escaped(t.source)+'</button>':'')+'</div>';
}
function render(){
  const top=feed.scrollTop;
  $('count').textContent='· '+lesson.turns.filter(t=>t.you).length+' 轮';
  if(!lesson.turns.length){
    const p=sceneProfile(selection),m=material(selection);
    const intro=m&&selection.focus?m.opening:p.opening;
    feed.innerHTML='<div class="welcome"><div class="profile">'+avatar+'June · '+escaped(p.role)+'</div><h1>'+wordHTML(m&&selection.focus?m.part.name:selection.profile?p.topic:'What’s on your mind?')+'</h1><p>'+escaped((m&&selection.focus)||selection.profile?p.goal:'今天想聊什么？说英语，或者用中文问我。')+'</p>'+
      '<div class="starter"><small>点词查音标，点喇叭听整句 · '+escaped(p.title)+'</small>'+pairHTML(intro,'id="sample"')+'</div><button class="link" id="lead">让 June 先开口 '+icon('arrow')+'</button></div>';
  }else feed.innerHTML=lesson.turns.map(entry).join('');
  if(follow)scrollEnd();else feed.scrollTop=top;
  updateNote();draw();
}
function noteFor(t){return t.tip?t.tip.slice(1,3):t.say[0]}
function noteHTML(t,k){
  const line=noteFor(t);if(!line)return '';
  return '<div class="note" data-note="'+k+'"><div class="hint"><div class="tag">第 '+(k+1)+' 条 · '+(t.tip?escaped(t.tip[0])+'建议':'本轮例句')+'</div><button aria-label="收藏" class="fav" data-fav="'+k+'" aria-pressed="'+!!t.saved+'">'+icon('heart')+'</button></div>'+
    '<div class="en" lang="en">'+wordHTML(line[0])+'</div><div class="zh">'+escaped(line[1])+'</div>'+
    (t.tip?'<div class="tip"><strong>用法提示</strong><p>'+wordHTML(t.tip[3])+'</p></div>':'')+
    '<div class="actions"><button data-demo="'+k+'">'+icon('audio')+'听示范</button><button class="primary" data-practice="'+k+'">'+icon('mic')+'跟读一句</button></div></div>';
}
function updateNote(){
  const list=$('lesson'),top=list.scrollTop,before=list.scrollHeight;
  const entries=lesson.turns.flatMap((t,k)=>t.heard&&t.heard>=t.say.length?[{t,k}]:[]).reverse();
  $('noteCount').textContent=entries.length?entries.length+' 条':'';
  const hasNotes=entries.length>0;
  $('brief').hidden=hasNotes||(!material(selection)&&!selection.profile);
  document.querySelector('.drawing').hidden=hasNotes||!$('brief').hidden;
  if(!hasNotes){
    list.innerHTML='<div class="note"><span class="tag">边聊边学</span><p>June 会把例句、语法和表达建议记在这里。每条笔记都可以收藏、听示范或跟读。</p><button class="link" data-config>调整语速、难度和纠错频率</button></div>';
    return;
  }
  // Keep previous nodes (and any open dictionary card) when the latest turn changes.
  const keep=new Set();
  for(const {t,k} of entries){
    keep.add(t.id);
    const key=JSON.stringify([t.tip,t.say[0],k]);
    const old=noteNodes.get(t.id);
    if(old?.key===key)continue;
    const template=document.createElement('template');
    template.innerHTML=noteHTML(t,k);
    noteNodes.set(t.id,{key,node:template.content.firstElementChild});
  }
  for(const id of noteNodes.keys())if(!keep.has(id))noteNodes.delete(id);
  const nodes=entries.map(({t})=>noteNodes.get(t.id).node);
  if(nodes.length!==list.childElementCount||nodes.some((n,i)=>list.children[i]!==n)){
    list.replaceChildren(...nodes);
    list.scrollTop=top>4?top+list.scrollHeight-before:0;
  }
}
function clearAudio(){
  speaker.clear();stopMine();recordings.clear();resumePoint=null;
}
function selectLesson(existing){
  stop();close();stash();clearAudio();notice('');failed=null;approved=false;share=false;
  const p=sceneProfile(selection),m=material(selection);
  const title=m&&selection.focus?m.part.name:selection.profile?p.topic:'自由交流';
  lesson=existing||{id:nextId(),created:Date.now(),title,selection:{...selection},sourceKey:signature(selection),turns:[]};
  noteNodes.clear();$('lesson').scrollTop=0;
  lessonSnapshot=existing?JSON.stringify(existing):'';remoteLessonChange='';keepLesson=!!existing&&prefs.save;
  $('profile').textContent=p.title;$('subject').textContent=title;document.title='Along · '+title;
  $('sessionLabel').textContent=m||selection.profile?p.me+' × '+p.role:'';
  $('contextBar').hidden=!m;
  $('contextBar').textContent=m?(selection.focus?'话题 · ':'参考 · ')+m.lib.name+' / '+m.part.name+'  ›':'';
  $('brief').innerHTML='<small>'+escaped(p.title)+' · June 扮演'+escaped(p.role)+'</small><strong>'+escaped(title)+'</strong><span>'+escaped(p.goal)+'</span>'+(m?'<button id="readSource">查看背景与术语 '+icon('arrow')+'</button>':'');
  const facts=m&&selection.focus?[...m.part.facts,...m.lib.facts]:[];
  $('cue').hidden=!facts.length;$('rotate').hidden=facts.length<2;
  let index=0;
  function nextFact(){
    $('cueName').textContent='试着用英文描述 · '+(index+1)+' / '+facts.length;
    $('cueText').innerHTML=wordHTML(facts[index]);index=(index+1)%facts.length;
  }
  $('rotate').onclick=nextFact;if(facts.length)nextFact();else $('cueText').textContent='';
  $('input').value='';$('typing').hidden=true;follow=true;render();
}
function consent(action){
  if(approved)return action();
  if(!service.token){checkService().then(()=>consent(action)).catch(()=>notice('请检查与课堂的连接。'));return}
  if(!prefs.model){
    if(service.teacher==='loading'){
      api('models',{}).then(menu=>{Object.assign(service,menu);selectDefault(menu);if(prefs.model)consent(action);else preferences()}).catch(e=>notice(e.message));
    }else preferences();
    return;
  }
  const m=material(selection);
  show('开始本次练习','<p class="explain">语音传到运行课堂的 Mac 转写。对话文字和必要历史'+(service.compatible?'':service.backend==='magpie'?'经 DSH 和 Magpie 网关':'经 DSH ACP ')+'发送给 '+escaped(modelLabel())+'。'+(location.protocol==='http:'&&!window.isSecureContext?'当前为明文 HTTP，请只在可信网络中使用。':'')+'练习结束后清空临时录音。</p>'+
    (m?'<div class="tip"><strong>'+escaped(m.lib.name+' / '+m.part.name)+'</strong><p>允许后只会发送下列范围内的相关片段及资料名，每轮最多 3400 个字符。</p><details><summary>查看可用片段</summary><div class="scope">'+escaped(passages(selection).map(r=>r.text).join('\n'))+'</div></details><label class="check"><input type="checkbox" id="share">允许本次练习使用这些资料</label></div>':'')+
    (service.phones?'<label class="check"><input type="checkbox" id="sharePhones">本次附上录音识别的音素，帮助老师辨别近音词（实验性，限 15 秒内）</label>':'')+
    '<label class="check"><input type="checkbox" id="keep"  '+(prefs.save?'checked':'')+'>在课堂 Mac 保存文字记录和收藏，所有访问者可读写</label>'+
    '<p class="guide">点击继续即同意发送对话文字。请勿说出密钥或私人信息。</p><button class="primary" id="agree">同意并继续</button>');
  $('agree').onclick=()=>{
    sharePhones=!!$('sharePhones')?.checked;share=!!$('share')?.checked;keepLesson=prefs.save=$('keep').checked;storePrefs();approved=true;
    close();draw();action();
  };
}
function emit(t,start=0){
  const k=lesson.turns.indexOf(t),items=t.say.slice();
  const coach=t.tip&&(prefs.mode!==0||t.tip[0]==='示范')&&!items.some(p=>p[0].includes(t.tip[1]));
  if(coach)items.push(coachingPair({...t,coached:true}));
  replying={turn:t,index:start};
  speaker.run(items.slice(start),offset=>{
    const i=replying.index=start+offset;
    if(i<t.say.length)t.heard=i+1;else t.coached=true;
    render();stash();
    return feed.querySelector(i<t.say.length?'[data-say="'+k+'-'+i+'"]':'[data-tip="'+k+'"]');
  },ok=>{
    replying=null;t.heard=t.say.length;stash();render();
    if(!ok)t.voiceFailed=true;
  });
}
function continueAnswer(){
  const t=lesson.turns.at(-1);
  if(!t?.cut||active||candidate||speaker.busy||practiceTarget!==null)return;
  follow=true;failed=null;notice('');
  if(resumePoint?.turn===t){
    const {say,tip,index}=resumePoint;
    resumePoint=null;t.say=say;t.tip=tip;t.cut=false;
    render();emit(t,index);
  }else{
    // No saved audio/text for this part. Reuse the original turn and the consent gate.
    ask(t.you,recordings.get(t.id),true,!!t.heard);
  }
}
function ask(text,pcm,replace=false,extend=false,phones=''){
  if(!approved){consent(()=>ask(text,pcm,replace,extend));return}
  const previous=lesson.turns.at(-1);
  interrupt();
  resumePoint=null;failed=null;
  const id=nextId();
  if(replace&&!extend){const old=lesson.turns.pop();if(old)recordings.delete(old.id)}
  const past=lesson.turns;
  const context=references(selection,[past.at(-1)?.you||'',text].join(' ').trim());
  const request={id,text:extend?'请接着历史中最后一条被打断的回答继续说，直接从已说的内容往下讲，不重复，不用解释中断。':text,
    model:prefs.model,effort:prefs.effort,history:recent(past),profile:selection.profile,mode:prefs.mode,level:prefs.level,share,context,focus:selection.focus};
  if(sharePhones&&phones&&pcm&&!extend)Object.assign(request,{phones,sharePhones:true});
  const t=extend?previous:{id,you:text,say:[],heard:0};
  const a=active={id,turn:t,ctrl:new AbortController(),since:Date.now()};
  setTimeout(()=>{if(active===a)draw()},3600);
  if(context)t.source=material(selection).lib.name+' · '+material(selection).part.name;
  if(pcm&&!extend){
    if(recordings.size>=12)recordings.delete(recordings.keys().next().value);
    recordings.set(t.id,pcm);
  }
  if(!extend)past.push(t);
  follow=true;notice('');render();
  // A reply can arrive while the learner's interruption is still being transcribed.
  const settle=callback=>{
    if(active!==a)return;
    if(candidate){a.ready=callback;return}
    callback();
  };
  api('ask',request,false,a.ctrl).then(out=>{
    if(active===a&&candidate&&!out.cancelled){
      a.buffered={turn:t,say:t.say.concat(out.say),tip:out.tip,index:t.heard};
    }
    settle(()=>{
      active=null;
      if(out.cancelled){t.cut=true;stash();render();return}
      const start=t.heard;
      t.say=t.say.concat(out.say);t.tip=out.tip;delete t.cut;
      service.teacher='ready';emit(t,start);
    });
  },e=>settle(()=>{
    active=null;
    if(e.status===402){service.teacher='insufficient_balance';mic.stop()}
    failed={message:e.message,retry:()=>ask(text,pcm,true,extend)};
    render();
  }));
}
// A sound is tentative until we know what was said. Keep the teacher request independent.
function onSpeechStart(kind='capture'){
  const resume=candidate?.resume??(speaker.busy&&(!speaker.paused||!!lookupCard?.resume));
  closeLookup(false);stopMine();
  candidate?.ctrl.abort();
  candidate={kind,ctrl:new AbortController(),resume};
  if(speaker.busy&&!speaker.paused)speaker.pause();
  notice('');
  return candidate;
}
function releaseInput(){
  const input=candidate;
  if(!input)return;
  candidate=null;
  if(input.resume&&speaker.busy&&speaker.paused)speaker.pause();
  active?.ready?.();
  draw();
}
function emptyInput(message='没听清，麻烦再说一次。'){
  const interrupted=speaker.busy||active;
  releaseInput();
  if(!interrupted)notice(message);
}
async function onAudio(pcm){
  const a=onSpeechStart('asr'),practice=practiceTarget;
  let text,phones;
  try{
    const include=approved&&sharePhones&&practice===null&&pcm.byteLength<=32000*15;
    ({text,phones}=await api(include?'asr?phones=1':'asr',pcm,false,a.ctrl));
  }catch(e){
    if(candidate!==a)return;
    const interrupted=speaker.busy||active;
    if(!canListen())practiceTarget=null;
    releaseInput();
    if(!interrupted&&practice===null)failed={message:e.message,retry:()=>onAudio(pcm)};
    notice(e.message);return;
  }
  if(candidate!==a)return;
  if(practice!==null){candidate=null;if(practiceTarget===practice)finishPractice(text,pcm);return}
  const cmd=(text||'').toLowerCase().replace(/[\s\p{P}]/gu,'');
  const cut=lesson.turns.at(-1)?.cut;
  if(!/[\p{L}\p{N}]/u.test(cmd)||((speaker.busy||active||cut)&&/^(?:[嗯呃额唔]+|u+h+|u+m+|h+m+)+$/.test(cmd))){
    emptyInput();return;
  }
  if(/^(请?继续(回答|说|讲)?|接着说|接着讲|goon|pleasecontinue|continue|keepgoing)$/.test(cmd)&&(speaker.busy||active||cut)){
    a.resume=true;releaseInput();continueAnswer();return;
  }
  const last=lesson.turns.findLast(t=>t.heard);
  if(/^(再说一遍|请再说一遍|重复一下|再来一遍|saythatagain|repeatplease)$/.test(cmd)&&last){
    replay(lesson.turns.indexOf(last));return;
  }
  if(/^(慢一点|说慢点|慢点说|slowdown|moreslowly)$/.test(cmd)){
    prefs.speed=.8;storePrefs();if(last)replay(lesson.turns.indexOf(last));else releaseInput();return;
  }
  if(/^(关掉中文|关闭翻译|不要中文|打开翻译|打开中文)$/.test(cmd)){
    prefs.zh=cmd.startsWith('打开');storePrefs();releaseInput();return;
  }
  if(/^(让我想想|等一下|暂停|暂停收音|waitasecond)$/.test(cmd)){interrupt();mic.stop();notice('已暂停，准备好后可继续回答或打开麦克风。');return}
  if(/^(结束练习|结束对话|endthelesson)$/.test(cmd)){review();return}
  if(/^(先别纠错|不要纠错|只聊天)$/.test(cmd)){prefs.mode=0;storePrefs();releaseInput();notice('已切换为只记笔记，不口头纠错。');return}
  ask(text,pcm,false,false,phones);
}
function toggleMic(){
  if(!canListen()){microphoneHelp();return}
  if(mic.on||mic.starting){if(practiceTarget!==null)interrupt();practiceTarget=null;mic.stop();return}
  consent(async()=>{
    const fresh=!lesson.turns.length;
    await mic.start();
    if(mic.on&&fresh&&prefs.auto){
      const epoch=mic.epoch;
      setTimeout(()=>{
        if(mic.epoch===epoch&&mic.on&&approved&&!mic.speaking&&!lesson.turns.length&&practiceTarget===null&&!active&&!candidate&&!speaker.busy)ask('');
      },950);
    }
  });
}
function replay(k){
  interrupt();
  const t=lesson.turns[k];
  const items=t.say.slice(0,t.heard);
  if(t.coached&&t.tip)items.push(coachingPair(t));
  speaker.run(items,i=>{
    const el=feed.querySelector(i<t.heard?'[data-say="'+k+'-'+i+'"]':'[data-tip="'+k+'"]');
    if(el?.closest('details'))el.closest('details').open=true;
    el?.scrollIntoView({block:'nearest'});return el;
  });
}
function playOwn(pcm){
  interrupt();
  const buffer=new ArrayBuffer(44+pcm.byteLength),v=new DataView(buffer);
  function str(pos,s){for(let i=0;i<s.length;i++)v.setUint8(pos+i,s.charCodeAt(i))}
  str(0,'RIFF');v.setUint32(4,36+pcm.byteLength,true);str(8,'WAVEfmt ');v.setUint32(16,16,true);
  v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,16000,true);v.setUint32(28,32000,true);
  v.setUint16(32,2,true);v.setUint16(34,16,true);str(36,'data');v.setUint32(40,pcm.byteLength,true);
  new Int16Array(buffer,44).set(pcm);
  const url=URL.createObjectURL(new Blob([buffer],{type:'audio/wav'}));
  mic.stop();ownAudio=new Audio(url);
  ownAudio.onended=ownAudio.onpause=()=>URL.revokeObjectURL(url);
  ownAudio.play().catch(()=>{URL.revokeObjectURL(url);notice('录音播放失败')});
}
function practice(k){
  const line=noteFor(lesson.turns[k]);
  show('跟读一句',pairHTML(line,'data-demo="'+k+'"')+'<p class="guide">先点例句听示范。录完可回听和核对转写，跟读仅在课堂 Mac 上转写，不评判发音。</p><button class="primary" id="record">开始跟读</button>');
  if(!canListen())$('record').textContent='选择跟读录音';
  $('record').onclick=async()=>{
    if(!canListen()){stop();close();chooseClip(k);return}
    stop();close();practiceTarget=k;
    $('partial').textContent=line[0];$('partial').hidden=false;
    await mic.start();if(!mic.on)practiceTarget=null;draw();
  };
}
function finishPractice(text,pcm){
  const k=practiceTarget;practiceTarget=null;mic.stop();
  const line=noteFor(lesson.turns[k]);
  show('对照回听',pairHTML(line,'data-demo="'+k+'"')+'<div class="tip">本地转写<p>'+escaped(text||'没有听清，再试一次吧。')+'</p></div><p class="guide">识别结果仅供核对内容，不能据此判断读音。</p><div class="actions"><button id="listenMine">听我的录音</button><button data-practice="'+k+'">再练一次</button></div><button class="primary" data-continue>回到对话</button>');
  $('listenMine').onclick=()=>playOwn(pcm);
}
function review(){
  stop();stash();clearAudio();approved=false;share=false;failed=null;render();
  const cards=lesson.turns.flatMap((t,i)=>t.heard?[i]:[]);
  const focus=cards.filter(i=>lesson.turns[i].tip||lesson.turns[i].saved);
  show('本次练习回顾','<p class="guide">'+lesson.turns.filter(t=>t.you).length+' 次发言 · '+lesson.turns.filter(t=>t.tip).length+' 条建议 · '+(keepLesson&&prefs.save?'Mac 共享文字':'不保存新记录')+'</p>'+
    ((focus.length?focus:cards).slice(-3).map(i=>noteHTML(lesson.turns[i],i)).join('')||'<p>练习后可在这里回听例句和建议。</p>')+
    '<div class="actions"><button data-continue>回到对话</button><button class="primary" id="restart">新练习</button></div>');
  $('restart').onclick=()=>{if(sharedSelection)selection={...sharedSelection};selectLesson()};
}
function historyPanel(){
  stop();stash();
  let favorites=false,visible=[];
  show('练习记录','<div class="paneScroll"><div class="historyTools"><input type="search" id="findLesson" placeholder="搜索话题、英文或中文" aria-label="搜索记录">'+
    '<button id="onlySaved" aria-pressed="false">'+icon('heart')+'有收藏</button></div>'+
    '<div class="quiet" id="historyCount" role="status"></div><div id="results"></div></div>'+
    '<div class="paneFoot"><button data-config>记录设置</button><button class="primary" id="exportNotes">导出记录</button></div>');
  modal.className='panel historyPanel';
  function results(){
    const q=$('findLesson').value.trim().toLowerCase();
    const rows=[];
    visible=[];
    archive.forEach((l,i)=>{
      const saved=l.turns.filter(t=>t.saved).length;
      if(favorites&&!saved)return;
      const match=l.turns.find(t=>[t.you,...t.say.flat(),...(t.tip||[])].join(' ').toLowerCase().includes(q));
      if(q&&!l.title.toLowerCase().includes(q)&&!match)return;
      visible.push(l);
      const t=q&&match?match:l.turns.at(-1);
      const preview=t?.you||t?.say[0]?.[0]||'';
      const date=new Date(l.created).toLocaleString('zh-CN',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});
      rows.push('<article class="historyItem"><button data-resume="'+i+'" class="openLesson"><span><small>'+date+' · '+l.turns.length+' 轮'+(saved?' · 收藏 '+saved:'')+'</small><strong>'+escaped(l.title)+'</strong><span>'+escaped(preview)+'</span></span>'+icon('arrow')+'</button>'+
        '<button class="delLesson" data-remove="'+i+'" aria-label="删除这条记录">删除</button></article>');
    });
    $('historyCount').textContent=visible.length+' 条 · 课堂 Mac 共享';
    $('results').innerHTML=rows.join('')||'<div class="blankState">'+icon('book')+'<strong>'+(archive.length?'没有匹配的记录':'还没有练习记录')+'</strong><p>'+(archive.length?'换个关键词或取消收藏筛选。':prefs.save?'完成一次练习后，就能在这里继续。':'在记录设置中打开「保存文字与收藏」，下次可接着练。')+'</p></div>';
    $('exportNotes').disabled=!visible.length&&!lesson.turns.length;
    $('exportNotes').textContent=visible.length?'导出 '+visible.length+' 条记录':'导出当前练习';
  }
  refreshHistory=results;
  $('findLesson').oninput=results;
  $('onlySaved').onclick=()=>{favorites=!favorites;$('onlySaved').setAttribute('aria-pressed',favorites);results()};
  results();
  $('exportNotes').onclick=()=>{
    const rows=visible.length?visible:[lesson];
    const text=rows.map(l=>['# '+l.title,new Date(l.created).toLocaleString(),...l.turns.flatMap(t=>[
      t.you?'我 · '+t.you:'',...t.say.slice(0,t.heard).map(pair=>pair.join(' / ')),
      t.tip?(t.saved?'★ ':'')+t.tip.join(' / '):''])].filter(Boolean).join('\n\n')).join('\n\n');
    const a=document.createElement('a');a.download='Along-'+new Date().toISOString().slice(0,10)+'.txt';
    a.href=URL.createObjectURL(new Blob([text],{type:'text/plain'}));a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),5000);
  };
}
function preferences(){
  const pending=failed;
  const select=(id,label,values)=>'<label class="field">'+label+'<select id="pref-'+id+'">'+values.map(([key,text])=>'<option value="'+escaped(key)+'" '+(String(prefs[id])===String(key)?'selected':'')+'>'+escaped(text)+'</option>').join('')+'</select></label>';
  const toggle=(id,title,help,on)=>'<label class="switchRow"><span>'+title+'<small>'+help+'</small></span><input type="checkbox" role="switch" id="'+id+'" '+(on?'checked':'')+'></label>';
  show('设置','<div class="paneScroll"><section class="block"><div class="blockTitle">对话模型<button id="refreshModels">'+icon('back')+'刷新列表</button></div>'+
    '<div class="modelRow"><label class="field"><span id="providerTitle">供应商与模型</span><select id="pref-model"></select></label><label class="field">思考强度<select id="pref-effort"></select></label></div>'+
    '<div id="modelHint" role="status" class="quiet"></div></section>'+
    '<section class="block"><div class="blockTitle">教学与语音</div><div class="twoFields">'+
    select('level','口语难度',[[0,'入门 · 简单短句'],[1,'自适应'],[2,'进阶 · 专业表达']])+
    select('mode','纠错方式',[[0,'自由聊 · 只做笔记'],[1,'均衡 · 先回答再提醒'],[2,'精练 · 解释用法']])+
    select('voice','英文音色',[['','自动 · 优先设备本地音色'],['server','Mac · Samantha'],...localVoices().map(v=>[v.voiceURI,v.name+' · '+v.lang])])+
    select('delay','停顿多久后接话',[[600,'快速 · 0.6 秒'],[900,'适中 · 0.9 秒'],[1500,'放慢 · 1.5 秒'],[2200,'耐心 · 2.2 秒']])+
    '</div></section><section class="block toggles">'+
    toggle('auto','自动接话','停止说话后自动提交，关闭后需手动发送。',prefs.auto)+
    toggle('headphones','耳机模式','允许说话打断老师。使用外放时请关闭，避免回声。',prefs.headphones)+
    toggle('saveHistory','保存文字与收藏','共享到课堂 Mac，不保存原始录音。',prefs.save)+
    (share?'<button class="link" id="revoke">撤销资料授权并开始新练习</button>':'')+'</section></div>'+
    '<div class="paneFoot"><button data-dismiss>取消</button><button class="primary" id="savePrefs">保存设置</button></div>');
  modal.className='panel preferencesPanel';
  const info=document.createElement('p');
  info.className='quiet';
  info.textContent='设置、资料与已保存记录由课堂 Mac 共享。能连接此服务的人均可读写。';
  if(read(storageKey,null)||read(prefKey,null)||read(archiveKey,[]).length){
    const button=document.createElement('button');button.className='link';button.textContent='导入此浏览器旧数据';
    button.onclick=importLegacy;info.append(' ',button);
  }
  panel.querySelector('.paneScroll').append(info);
  modelMenu();
  if($('revoke'))$('revoke').onclick=()=>selectLesson();
  $('auto').onchange=()=>{
    const manual=!$('auto').checked;
    $('headphones').disabled=manual;$('pref-delay').disabled=manual;
    if(manual)$('headphones').checked=false;
  };
  $('auto').onchange();
  $('savePrefs').onclick=()=>{
    for(const k of ['level','mode','delay'])prefs[k]=+$('pref-'+k).value;
    if($('pref-model').value){
      if(prefs.model!==$('pref-model').value){approved=false;share=false}
      prefs.model=$('pref-model').value;prefs.effort=$('pref-effort').value;
    }
    prefs.voice=$('pref-voice').value;prefs.auto=$('auto').checked;keepLesson=prefs.save=$('saveHistory').checked;
    prefs.headphones=prefs.auto&&$('headphones').checked;
    storePrefs();close();
    if(pending)failed={message:'上轮未完成，可用当前设置重新发送。',retry:pending.retry};
    draw();
  };
}
document.addEventListener('click',e=>{
  const b=e.target.closest('.sentence')||e.target.closest('button');if(!b)return;
  const d=b.dataset;
  if(b.id==='sample'){interrupt();speaker.run([[b.querySelector('.en').textContent]],()=>b)}
  if(b.id==='lead')consent(()=>ask(''));
  if(b.id==='retry')failed?.retry();
  if('dismiss'in d){close();return}
  if('config'in d)preferences();
  if('replay'in d)replay(+d.replay);
  if('own'in d&&recordings.has(d.own))playOwn(recordings.get(d.own));
  if('say'in d||'tip'in d||'demo'in d){
    const pair='demo'in d?noteFor(lesson.turns[+d.demo]):[b.querySelector('.en').textContent];
    interrupt();speaker.run([pair],()=>b);
  }
  if('fav'in d){
    const t=lesson.turns[+d.fav];t.saved=!t.saved;
    document.querySelectorAll('[data-fav="'+d.fav+'"]').forEach(el=>el.setAttribute('aria-pressed',t.saved));
    stash();if(!modal.open)notice(t.saved?(keepLesson&&prefs.save?'已保存到本次记录':'已收藏 · 未开启记录，仅本页保留'):'取消收藏');
  }
  if('practice'in d)practice(+d.practice);
  if('continue'in d){stop();close();scrollEnd()}
  if('cite'in d&&material(selection))viewMaterial();
  if('edit'in d){
    const k=+d.edit;
    show('更正识别内容','<textarea id="amend" maxlength="3000" aria-label="更正内容"></textarea><p class="guide">更新后会重新回答这一句，并移除本轮旧建议。</p><button class="primary" id="resubmit">重新回答</button>');
    modal.classList.add('settings');$('amend').value=lesson.turns[k].you;
    $('resubmit').onclick=()=>{const text=$('amend').value.trim();if(text){close();consent(()=>ask(text,null,true))}};
  }
  if('resume'in d){
    const l=structuredClone(archive[+d.resume]);
    selection=restoreSelection(l);saveSettings();selectLesson(l);
    if(selection.source<0&&l.sourceKey)notice('原资料已修改或移除，仅恢复文字记录。');
  }
  if('remove'in d){
    const i=+d.remove;
    if(!b.dataset.confirm){
      b.dataset.confirm='1';b.textContent='确认删除';b.setAttribute('aria-label','确认删除');
      setTimeout(()=>{delete b.dataset.confirm;b.textContent='删除';b.setAttribute('aria-label','删除这条记录')},4000);return
    }
    const [deleted]=archive.splice(i,1);
    if(deleted.id===lesson.id){lesson=null;selectLesson()}
    saveShared('lesson:'+deleted.id,null);historyPanel();
  }
});
function sendText(){
  const text=$('input').value.trim();if(!text)return;
  consent(()=>{$('input').value='';ask(text)});
}
$('send').onclick=sendText;
$('input').onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)sendText()};
$('keyboard').onclick=()=>{if(practiceTarget!==null)interrupt();mic.stop();practiceTarget=null;$('typing').hidden=false;$('input').focus();draw()};
$('untyp').onclick=()=>{$('typing').hidden=true};
$('phone').onclick=phoneDialog;
$('clip').onclick=()=>consent(()=>chooseClip());
$('next').onclick=toggleMic;
$('pass').onclick=()=>{
  if(mic.speaking||mic.manual)mic.finish();
  else{onSpeechStart();mic.manual=true;draw()}
};
$('continueAnswer').onclick=continueAnswer;
$('cut').onclick=()=>{interrupt();if(practiceTarget!==null){practiceTarget=null;mic.stop()}draw()};
$('playpause').onclick=()=>speaker.pause();
$('speed').onclick=()=>{
  prefs.speed=prefs.speed===1?.8:prefs.speed===.8?1.2:1;
  if(speaker.audio)speaker.audio.playbackRate=prefs.speed;storePrefs();draw();
};
$('translation').onclick=()=>{prefs.zh=!prefs.zh;storePrefs();draw();if(follow)scrollEnd()};
$('end').onclick=()=>review();$('options').onclick=preferences;$('history').onclick=historyPanel;
$('notesBtn').onclick=()=>$('side').classList.add('visible');
$('hideNotes').onclick=()=>$('side').classList.remove('visible');
$('side').onclick=e=>{if(e.target===$('side'))$('hideNotes').click()};
$('dismiss').onclick=()=>{stop();close()};
modal.oncancel=e=>{e.preventDefault();stop();close()};
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&!modal.open){stop();close()}
  if(e.key===' '&&!modal.open&&!lookupCard&&!e.isComposing&&!e.target.closest('input,textarea,select,[contenteditable]')&&
      (speaker.busy||e.target===document.body)){
    e.preventDefault();if(e.repeat)return;
    if(speaker.busy||active||candidate)interrupt();else toggleMic();
  }
});
window.addEventListener('pagehide',()=>{stop();close();stash();clearAudio();approved=false;share=false;failed=null;if(syncReady&&outbox.size)syncClassroom()});
document.addEventListener('visibilitychange',()=>{if(document.hidden&&mic.on){mic.stop();notice('页面已切换，已暂停收音。')}});
async function poll(){
  if(polling)return;
  polling=true;
  try{await checkService()}catch{service={offline:true};draw()}
  finally{polling=false;setTimeout(poll,service.offline||service.asr==='loading'||service.teacher==='loading'?2500:20000)}
}
poll();
