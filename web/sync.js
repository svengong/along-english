// The Mac owns the shared documents. Only unsent changes need a browser copy.
const pendingKey='along.outbox.v1';
const outbox=new Map(read(pendingKey,[])),versions=new Map();
let knownFiles=[],knownPrefs={...prefs};
let cursor=0,syncing=false,syncTimer,syncWarning='',syncReady=false,refreshHistory=null;
let lessonSnapshot='',remoteLessonChange='',sharedSelection=null;
function persistQueue(){
  persistOK=write(pendingKey,[...outbox]);
  if(!persistOK)syncWarning='本页有改动未备份，请保持连接';
}
function saveShared(key,value){
  const doc={key,base:outbox.get(key)?.base??versions.get(key)??0,value:structuredClone(value)};
  if(key==='context'){
    // Only new or edited files can be added during a conflict. A stale selection
    // must not bring back an unchanged file deleted on another device.
    doc.added=value.files.flatMap((f,i)=>knownFiles.some(o=>o.name===f.name&&o.text===f.text)?[]:[i]);
  }
  if(key==='prefs')doc.original={...knownPrefs};
  outbox.set(key,doc);
  persistQueue();
  if(syncReady&&!syncing){clearTimeout(syncTimer);syncTimer=setTimeout(syncClassroom,80)}
  draw();
}
function remember(key,value,rev){
  versions.set(key,rev);
  if(key==='context')knownFiles=value.files;
  if(key==='prefs')knownPrefs={...value};
}
function applyShared({key,value,rev},pending=false){
  if(!pending)remember(key,value,rev);
  if(key==='prefs'){
    if(approved&&prefs.model!==value.model){approved=false;share=false}
    if(!value.save)keepLesson=false;
    Object.assign(prefs,value);
    if(service.compatible&&service.models.length){prefs.model=service.models[0].items[0][0];prefs.effort=''}
  }else if(key==='context'){
    const next=value.files.map(o=>({...o,lib:parseLibrary(o.text,o.name)}));
    sources=next;
    const s=value.selection;
    sharedSelection={...s};
    if(s.source!==-1&&!getLibrary(s.source)?.topics[s.topic])sharedSelection.source=-1;
    if(lesson?.turns.length||approved){
      selection=restoreSelection(lesson);
      if(selection.source<0&&lesson.sourceKey){share=false;$('contextBar').hidden=true;$('cue').hidden=true}
    }else{
      selection={...sharedSelection};
      if(lesson&&!modal.open)selectLesson();
    }
  }else{
    const id=key.slice(7),i=archive.findIndex(l=>l.id===id);
    if(i>=0)archive.splice(i,1);
    if(value)archive.unshift(value);
    if(lesson?.id===id){
      remoteLessonChange=value?'edited':'deleted';
      if(!value){
        keepLesson=false;
        notice('这条记录已在其他设备删除，当前练习仅在此页保留。');
      }
    }
    if(modal.open&&modal.classList.contains('historyPanel'))refreshHistory?.();
  }
}
function acceptUpdate(row){
  const local=outbox.get(row.key);
  if(!local){applyShared(row);return}
  if(local.base===row.rev)return;
  // A stale editor must never overwrite a newer version or revive a deletion.
  if(JSON.stringify(local.value)===JSON.stringify(row.value)){
    remember(row.key,row.value,row.rev);outbox.delete(row.key);return;
  }
  outbox.delete(row.key);
  applyShared(row);
  if(row.key.startsWith('lesson:')&&local.value&&row.value){
    const copy=local.value;
    copy.id=nextId();copy.title+=' · 本端副本';
    if(lesson?.id===row.value.id){lesson.id=copy.id;lesson.title=copy.title;remoteLessonChange=''}
    archive.unshift(copy);saveShared('lesson:'+copy.id,copy);
    notice('另一设备同时续写了这次练习，已分别保留两份记录。');
  }else if(row.key==='context'){
    const added=mergeFiles((local.added||[]).map(i=>local.value.files[i]));
    if(added)saveSettings();
    notice('其他设备已更新知识库。已保留共享版本，并合并本端不同的资料。');
  }else if(row.key==='prefs'){
    for(const k of Object.keys(prefs)){
      if(local.original?.[k]===row.value[k])prefs[k]=local.value[k];
    }
    if(JSON.stringify(prefs)!==JSON.stringify(row.value))storePrefs();
    notice('已合并两端设置。同时修改的选项沿用 Mac 的版本。');
  }else notice('另一设备已更新这项内容，已采用 Mac 上的版本。');
}
function mergeFiles(files){
  const before=sources.length;
  for(const {name,text} of files){
    if(!sources.some(o=>o.text===text&&o.name===name))sources.push({name,text,lib:parseLibrary(text,name)});
  }
  return sources.length>before;
}
function deferUpdates(){
  return syncReady&&(mic.on||active||candidate||speaker.busy||(modal.open&&!modal.classList.contains('historyPanel')));
}
async function syncClassroom(){
  clearTimeout(syncTimer);
  if(syncing)return;
  if(syncReady&&!outbox.size&&(document.hidden||deferUpdates())){
    syncTimer=setTimeout(syncClassroom,2000);return;
  }
  syncing=true;
  const change=outbox.values().next().value;
  try{
    // During editing, acknowledge writes but defer incoming changes until the editor closes.
    const data=await api('sync',{after:cursor,change:change&&{key:change.key,base:change.base,value:change.value}});
    if(change&&data.ack){
      remember(change.key,change.value,data.ack);
      const current=outbox.get(change.key);
      if(current===change)outbox.delete(change.key);
      else if(current){current.base=data.ack;saveShared(current.key,current.value)}
    }
    if(!deferUpdates()){
      if(data.conflict)acceptUpdate(data.conflict);
      for(const row of data.updates){
        if((versions.get(row.key)||0)<row.rev)acceptUpdate(row);
      }
      cursor=data.after;
    }else if(data.conflict){
      // Let independent writes proceed while an editor still owns this document.
      const current=outbox.get(change.key);
      outbox.delete(change.key);outbox.set(change.key,current);
      syncWarning='有其他设备更新，结束收音或关闭面板后合并';
      return;
    }
    syncWarning='';
    if(change)persistQueue();
  }catch(e){
    syncWarning=e.status===413?'内容过大，未同步':e.status===400?'同步格式错误，请检查资料':'共享暂不可用，稍后重试';
  }finally{
    syncing=false;
    if(syncReady)draw();
    syncTimer=setTimeout(syncClassroom,syncWarning?6000:outbox.size?30:3000);
  }
}
function importLegacy(){
  const files=read(storageKey,null),oldPrefs=read(prefKey,null),old=read(archiveKey,[]);
  if(!files&&!oldPrefs&&!old.length)return;
  show('将旧数据导入共享课堂？','<p>此浏览器有 '+(files?.files?.length||0)+' 份资料、'+old.length+' 条记录'+(oldPrefs?'和设置':'')+'。导入后，所有可连接课堂的人都能查看和修改。原浏览器副本会保留。</p>'+
    '<p class="guide">合并未导入的资料和记录。已有共享设置时沿用 Mac 的设置。</p>'+
    '<div class="actions"><button id="skipImport">暂不导入</button><button id="doImport" class="primary">导入共享课堂</button></div>');
  $('skipImport').onclick=()=>{write('along.migrated',true);close()};
  $('doImport').onclick=()=>{
    if(oldPrefs&&!versions.has('prefs')){
      for(const k of Object.keys(prefs))if(Object.hasOwn(oldPrefs,k))prefs[k]=oldPrefs[k];
      normalizeModel();storePrefs();
    }
    if(files){
      const empty=!versions.has('context');
      mergeFiles(files.files);
      if(empty&&files.selection){
        selection={...files.selection};
        if(selection.source>0){
          const file=files.files[selection.source-1];
          selection.source=sources.findIndex(o=>o.name===file.name&&o.text===file.text)+1;
        }
      }
      saveSettings();
    }
    for(const item of old){
      const key='lesson:'+item.id;
      if(!versions.has(key)&&!outbox.has(key)){archive.push(item);saveShared(key,item)}
    }
    write('along.migrated',true);close();selectLesson();notice('旧数据已合并，正在同步到课堂 Mac。');
  };
}
async function startClassroom(){
  document.body.inert=true;
  try{
    for(const change of outbox.values()){
      versions.set(change.key,change.base);
      applyShared(change,true);
    }
    await syncClassroom();
  }finally{
    syncReady=true;selectLesson();document.body.inert=false;
    if(!read('along.migrated',false))importLegacy();
  }
}
document.addEventListener('visibilitychange',()=>{if(syncReady)syncClassroom()});
window.addEventListener('focus',()=>{if(syncReady)syncClassroom()});
