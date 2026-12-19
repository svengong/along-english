function modelLabel(value=prefs.model){
  for(const group of service.models||[]){
    const item=group.items.find(([v])=>v===value);
    if(item)return group.name+' · '+item[1];
  }
  return value;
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
  let levels={},defaults={};
  function strengths(){
    const value=model.value,rows=levels[value]||[];
    const labels={off:'关闭',low:'低',medium:'中',high:'高',max:'最高',xhigh:'极高'};
    const defaultLabel=defaults[value]?'默认 · '+defaults[value]:'模型默认';
    effort.replaceChildren(new Option(rows.length?defaultLabel:'不可调',''));
    for(const [key,name] of rows)effort.add(new Option(labels[key]?labels[key]+' · '+key:name,key));
    const saved=choices.get(value);
    effort.value=rows.some(([key])=>key===saved)?saved:'';
    effort.disabled=!rows.length;
    hint.textContent=value||'原模型已不在 Magpie 中，请重新选择。';
    model.title=value;
  }
  async function reload(){
    const current=model.value||prefs.model;
    model.disabled=effort.disabled=refresh.disabled=save.disabled=true;
    hint.textContent='正在读取模型…';
    try{
      const menu=await api('models',{});
      if(!model.isConnected)return;
      Object.assign(service,menu);
      $('providerTitle').textContent=menu.compatible?'兼容接口':'Magpie 模型';
      levels=menu.efforts;defaults=menu.defaults||{};
      model.replaceChildren();
      for(const group of menu.models){
        const list=document.createElement('optgroup');
        list.label=group.name;
        for(const [key,name] of group.items)list.append(new Option(name,key));
        model.append(list);
      }
      const selected=menu.compatible?menu.models[0].items[0][0]:current;
      if(!Object.hasOwn(levels,selected)){
        const placeholder=new Option('请选择模型','');
        placeholder.disabled=true;
        model.prepend(placeholder);
      }
      model.value=Object.hasOwn(levels,selected)?selected:'';
      model.disabled=false;
      strengths();
      draw();
    }catch(e){
      model.replaceChildren(new Option('网关暂不可用',''));
      effort.replaceChildren(new Option('—',''));
      hint.textContent=e.message;
    }finally{refresh.disabled=save.disabled=false}
  }
  model.onchange=strengths;
  effort.onchange=()=>choices.set(model.value,effort.value);
  refresh.onclick=reload;
  reload();
}
