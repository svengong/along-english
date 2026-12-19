function selectDefault(menu){
  if(approved||!menu.defaultModel||(!menu.compatible&&prefs.model))return;
  prefs.model=menu.defaultModel;
  prefs.effort=menu.backend==='magpie'&&prefs.model==='deepseek/deepseek-flash'?'high':'';
}
function modelLabel(value=prefs.model){
  for(const group of service.models||[]){
    const item=group.items.find(([v])=>v===value);
    if(item)return group.name+' · '+item[1];
  }
  return value?.startsWith('acp:')?'请重新选择 DSH 模型':value||'请在设置中选择模型';
}
function teacherLabel(){
  if(service.teacher==='loading')return '老师连接中';
  const name=modelLabel(),short=name.length>34?name.slice(0,32)+'…':name;
  return short+' · '+(prefs.effort||service.defaults?.[prefs.model]||'默认');
}
function modelMenu(){
  const model=$('pref-model'),effort=$('pref-effort'),save=$('savePrefs');
  const hint=$('modelHint'),refresh=$('refreshModels');
  const choices=new Map([[prefs.model,prefs.effort]]);
  let levels={},defaults={},version=0;
  async function strengths(){
    const value=model.value,seq=++version;
    const labels={off:'关闭',low:'低',medium:'中',high:'高',max:'最高',xhigh:'极高'};
    if(value&&service.backend==='dsh'&&!Object.hasOwn(levels,value)){
      save.disabled=effort.disabled=true;
      effort.replaceChildren(new Option('正在读取…',''));
      try{
        const result=await api('efforts',{model:value});
        if(seq!==version||!model.isConnected)return;
        levels[value]=result.efforts;defaults[value]=result.default;
      }catch(e){
        if(seq!==version||!model.isConnected)return;
        effort.replaceChildren(new Option('读取失败',''));
        hint.textContent=e.message;return;
      }
    }
    const rows=levels[value]||[];
    const defaultLabel=defaults[value]?'默认 · '+defaults[value]:'模型默认';
    effort.replaceChildren(new Option(rows.length?defaultLabel:'不可调',''));
    for(const [key,name] of rows)effort.add(new Option(labels[key]?labels[key]+' · '+key:name,key));
    const saved=choices.get(value);
    effort.value=rows.some(([key])=>key===saved)?saved:'';
    effort.disabled=!rows.length;
    save.disabled=false;
    hint.textContent=value?modelLabel(value):'原模型已不可用，请重新选择。';
    model.title=hint.textContent;
  }
  async function reload(force=false){
    const current=model.value||prefs.model;
    ++version;
    model.disabled=effort.disabled=refresh.disabled=save.disabled=true;
    hint.textContent='正在读取模型…';
    try{
      const menu=await api('models',{refresh:force});
      if(!model.isConnected)return;
      Object.assign(service,menu);
      selectDefault(menu);
      $('providerTitle').textContent=menu.compatible?'兼容接口':menu.backend==='magpie'?'Magpie 模型':'DSH 供应商与模型';
      levels=menu.efforts;defaults=menu.defaults||{};
      model.replaceChildren();
      for(const group of menu.models){
        const list=document.createElement('optgroup');
        list.label=group.name;
        for(const [key,name] of group.items)list.append(new Option(name,key));
        model.append(list);
      }
      const selected=menu.compatible?menu.defaultModel:current||menu.defaultModel;
      const exists=Array.from(model.options).some(item=>item.value===selected);
      if(!exists){
        const placeholder=new Option('请选择模型','');
        placeholder.disabled=true;
        model.prepend(placeholder);
      }
      model.value=exists?selected:'';
      model.disabled=false;
      await strengths();
      draw();
    }catch(e){
      model.replaceChildren(new Option('模型列表不可用',''));
      effort.replaceChildren(new Option('—',''));
      hint.textContent=e.message;
      save.disabled=false;
    }finally{refresh.disabled=false}
  }
  model.onchange=strengths;
  effort.onchange=()=>choices.set(model.value,effort.value);
  refresh.onclick=()=>reload(true);
  reload();
}
