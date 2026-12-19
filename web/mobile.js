// randomUUID and live capture are secure-context APIs. getRandomValues works on LAN HTTP.
function nextId(){
  if(crypto.randomUUID)return crypto.randomUUID();
  return Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('');
}
function canListen(){
  return !!(window.isSecureContext&&navigator.mediaDevices?.getUserMedia&&window.AudioWorkletNode);
}
function trustHelp(){
  return '<details class="trustSteps" '+(/iPhone|iPad/i.test(navigator.userAgent)?'open':'')+'><summary>iPhone / iPad</summary>'+
    '<p>用 Safari 下载，进入「设置 → 已下载描述文件」安装。再到「通用 → 关于本机 → 证书信任设置」，为上面的 Along 根证书开启完全信任。</p></details>'+
    '<details class="trustSteps" '+(/Android/i.test(navigator.userAgent)?'open':'')+'><summary>Android</summary>'+
    '<p>在系统设置中搜索「安装证书」，选择「CA 证书」，再选择 Along-Root.cer。不同品牌的菜单名称可能不同。安装后使用 Chrome 打开课堂。</p></details>';
}
function phoneDialog(){
  const tls=service.https;
  const warning='<p class="quiet">课堂无需登录，能连接的人均可使用模型并读写资料、记录和设置。</p>';
  if(!tls?.url){
    show('手机访问','<div class="phoneLink"><img src="/phone.svg" alt="HTTP 课堂二维码"><strong>'+escaped(service.phone)+'</strong>'+
      '<p>普通 HTTP 支持上传录音和打字。要直接收音，请先停止课堂，再运行 <code>./along https</code>。</p>'+warning+'</div>');
    return;
  }
  show('用手机练口语','<div class="paneScroll">'+
    '<div class="phoneCodes"><section class="phoneLink"><b>1 · 首次下载证书</b><img src="/root.svg" alt="下载 Along 公开证书二维码">'+
      '<a href="/Along-Root.cer" download>在 Mac 上保存公开证书</a></section>'+
    '<section class="phoneLink"><b>2 · 扫码进入语音课堂</b><img src="/phone.svg" alt="HTTPS 课堂二维码"><strong>'+escaped(tls.url)+'</strong></section></div>'+
    '<div class="certInfo"><b>'+escaped(tls.name)+'</b><span>SHA-256 指纹</span><code>'+escaped(tls.fingerprint.slice(0,48))+'<br>'+escaped(tls.fingerprint.slice(48))+'</code></div>'+
    '<p class="quiet">根证书会影响整台手机的信任设置。扫码下载走 HTTP，安装前请核对手机证书与这里的指纹。无法核对时，用隔空投送或数据线传送 Mac 保存的证书。</p>'+
    trustHelp()+'<p class="quiet">手机与 Mac 连接同一网络。完成信任后，扫第二个码，点「开始语音对话」并允许麦克风。若有证书警告，请停止并检查证书与地址。</p>'+warning+'</div>');
  modal.className='panel phoneSetup';
}
function microphoneHelp(){
  const tls=service.https;
  if(window.isSecureContext){
    show('浏览器不支持实时收音','<p>请在最新版 Safari 或 Chrome 中打开课堂，允许麦克风访问。也可点上传按钮发送录音。</p>');
    return;
  }
  const start=tls?.url?'<a class="openVoice" href="'+escaped(tls.url)+'">打开 HTTPS 语音课堂 '+icon('arrow')+'</a>':'';
  show('开启手机实时收音','<div class="paneScroll"><p class="quiet">当前 HTTP 页面无法直接使用麦克风。上传录音和键盘输入仍可用。</p>'+
    (tls?'<div class="tip"><strong>首次使用 · 安装并信任根证书</strong><p>打开 Mac 上的「手机访问」，按说明获取证书。请在手机上核对证书与 Mac 显示的指纹。无法核对时，请使用隔空投送或数据线。</p></div>'+
      trustHelp()+'<p class="quiet">信任后在 HTTPS 页面点麦克风并允许收音。遇到证书警告请勿继续。'+(start?'':'请从 Mac 的「手机访问」扫码进入。')+'</p>':
      '<div class="tip">请在 Mac 停止原服务，运行 <code>./along https</code>，按「手机访问」里的步骤设置。</div>')+
    '</div>'+(start?'<div class="paneFoot">'+start+'</div>':''));
  modal.className='panel phoneSetup';
}
function chooseClip(practice=null){
  const version=requestVersion;
  const input=document.createElement('input');
  input.type='file';input.accept='audio/*,.m4a,.wav,.mp3,.webm,.aac,.ogg';
  input.onchange=async()=>{
    const file=input.files[0];
    if(!file||requestVersion!==version)return;
    if(file.size>16*1024*1024){notice('录音文件过大，请选择 16 MB 以内的短录音。');return}
    const a=onSpeechStart('audio');
    try{
      const ctx=new OfflineAudioContext(1,1,16000);
      const audio=await ctx.decodeAudioData(await file.arrayBuffer());
      if(candidate!==a)return;
      if(audio.duration<.2||audio.duration>60){releaseInput();notice('请选择 0.2 到 60 秒的录音。');return}
      const mixed=new Float32Array(audio.length);
      for(let ch=0;ch<audio.numberOfChannels;ch++){
        const data=audio.getChannelData(ch);
        for(let i=0;i<data.length;i++)mixed[i]+=data[i]/audio.numberOfChannels;
      }
      const pcm=Int16Array.from(mixed,x=>Math.max(-1,Math.min(1,x))*32767);
      practiceTarget=practice;
      await onAudio(pcm);
    }catch{
      if(candidate===a){practiceTarget=null;releaseInput();notice('无法读取这条录音，请改用 M4A、MP3 或 WAV。')}
    }
  };
  input.click();
}
