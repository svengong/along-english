const localVoices=()=>window.speechSynthesis?.getVoices().filter(v=>v.localService&&/^en[-_]/i.test(v.lang))||[];
localVoices();
class Playback{
  constructor(){this.seq=0;this.busy=false;this.paused=false;this.cache=new Map()}
  output(active){
    if(this.audible===active)return;
    this.audible=active;
    mic.playbackChanged(active);
  }
  cancel(){
    this.seq++;this.busy=false;this.paused=false;
    const utterance=this.speech,clip=this.audio;
    if(utterance){utterance.onend=null;utterance.onerror=null;window.speechSynthesis.cancel()}
    if(clip){clip.onended=null;clip.onerror=null;clip.pause();clip.removeAttribute('src');clip.load()}
    this.output(false);
    this.finish?.(false);this.finish=null;
    this.speech=null;this.audio=null;
    document.querySelectorAll('.active').forEach(b=>b.classList.remove('active'));
  }
  clear(){
    this.cancel();
    for(const p of this.cache.values())p.then(url=>url&&URL.revokeObjectURL(url));
    this.cache.clear();
  }
  native(){
    const vs=localVoices();
    if(prefs.voice==='server')return null;
    return vs.find(v=>v.voiceURI===prefs.voice)||vs.find(v=>/Samantha/.test(v.name))||vs.find(v=>v.lang==='en-US')||vs[0];
  }
  sound(text){
    if(!this.cache.has(text)){
      if(this.cache.size>=48){
        const oldest=this.cache.keys().next().value;
        this.cache.get(oldest).then(url=>url&&URL.revokeObjectURL(url));this.cache.delete(oldest);
      }
      this.cache.set(text,api('voice',{text},true).then(blob=>URL.createObjectURL(blob)).catch(()=>{this.cache.delete(text);return null}));
    }
    return this.cache.get(text);
  }
  pause(){
    this.paused=!this.paused;
    if(!this.paused&&(this.speech||this.audio))this.output(true);
    if(this.speech){if(this.paused)speechSynthesis.pause();else speechSynthesis.resume()}
    if(this.audio){
      const audio=this.audio;
      if(this.paused)audio.pause();
      else audio.play().catch(()=>{if(this.audio===audio&&!this.paused)this.finish?.(false)});
    }
    if(this.paused)this.output(false);
    draw();
  }
  async one(text,id,voice){
    if(!text||/[\u3400-\u9fff]/.test(text))return false;
    const src=voice?null:await this.sound(text);
    if(this.seq!==id||(!voice&&!src))return false;
    return new Promise(resolve=>{
      let timer;
      const end=ok=>{
        if(!timer)return;
        clearInterval(timer);timer=null;
        this.finish=null;this.speech=null;this.audio=null;
        resolve(ok);
      };
      let remaining=55;
      timer=setInterval(()=>{if(!this.paused&&--remaining<=0){
        if(this.speech)speechSynthesis.cancel();
        this.audio?.pause();end(false);
      }},1000);
      this.finish=end;
      // Gate both native speech and WAV before starting sound, across sentence gaps.
      if(!this.paused)this.output(true);
      if(voice){
        const u=this.speech=new SpeechSynthesisUtterance(text);
        u.voice=voice;u.lang=voice.lang;u.rate=prefs.speed;
        u.onend=()=>end(true);u.onerror=()=>end(false);
        speechSynthesis.resume();speechSynthesis.speak(u);
        if(this.paused)speechSynthesis.pause();
      }else{
        const a=this.audio=new Audio(src);
        a.playbackRate=prefs.speed;a.onended=()=>end(true);a.onerror=()=>end(false);
        if(!this.paused)a.play().catch(()=>{if(!this.paused)end(false)});
      }
    });
  }
  async run(items,showLine,complete){
    closeLookup(false);
    this.cancel();const id=this.seq;
    this.busy=true;draw();
    const voice=this.native();
    if(!voice)items.slice(0,2).forEach(item=>this.sound(item[0]));
    for(let i=0;i<items.length;i++){
      if(this.seq!==id)return;
      if(!voice&&i+1<items.length)this.sound(items[i+1][0]);
      if(!voice)await this.sound(items[i][0]);
      if(this.seq!==id)return;
      document.querySelectorAll('.active').forEach(b=>b.classList.remove('active'));
      showLine(i)?.classList.add('active');
      let ok=await this.one(items[i][0],id,voice);
      if(this.seq!==id)return;
      if(!ok&&voice)ok=await this.one(items[i][0],id,null);
      if(this.seq!==id)return;
      if(!ok){
        this.cancel();complete?.(false);notice('声音播放失败，字幕已保留。点喇叭重听或在设置中换音色。');draw();return;
      }
    }
    this.cancel();complete?.(true);draw();
  }
}
class Microphone{
  constructor(){
    this.epoch=0;this.part=0;this.on=false;this.starting=false;this.manual=false;this.floor=.002;
    this.blocked=false;this.generation=0;this.releaseTimer=null;
    this.reset();
  }
  syncGate(){
    this.generation++;
    this.node?.port.postMessage({blocked:this.blocked,generation:this.generation});
  }
  playbackChanged(active){
    clearTimeout(this.releaseTimer);
    if(active){
      // Hands-free turn taking and listening over the teacher are separate choices.
      if(prefs.auto&&prefs.headphones&&practiceTarget===null){
        if(this.blocked){this.blocked=false;this.syncGate()}
        return;
      }
      this.blocked=true;this.manual=false;
      this.reset(); // discard pre-roll and invalidate pending partial recognition
      this.syncGate();
      $('next').style.setProperty('--level',0);
      draw();
    }else if(this.blocked){
      // Let queued device output and room reflections decay before listening again.
      this.releaseTimer=setTimeout(()=>{
        this.blocked=false;
        this.syncGate();
        draw();
      },320);
    }
  }
  reset(){
    this.frames=[];this.pre=[];this.hits=0;this.silence=0;this.speaking=false;this.voiced=0;
    this.part++;this.partial='';this.fetching=false;
  }
  async start(){
    if(this.on||this.starting)return;
    const ticket=++this.epoch;
    this.starting=true;draw();
    const timeout=setTimeout(()=>{
      if(ticket===this.epoch&&this.starting){
        this.stop();notice('等待麦克风超时。请在系统和浏览器中允许麦克风，再重试。');
      }
    },22000);
    try{
      const ctx=this.ctx=new AudioContext({latencyHint:'interactive'});
      await ctx.resume();
      await ctx.audioWorklet.addModule('/recorder.js');
      if(ticket!==this.epoch)return;
      const stream=await navigator.mediaDevices.getUserMedia({audio:{
        echoCancellation:true,noiseSuppression:true,autoGainControl:true,channelCount:1
      }});
      if(ticket!==this.epoch){stream.getTracks().forEach(t=>t.stop());return}
      this.stream=stream;
      const track=stream.getAudioTracks()[0];
      track.onended=()=>{this.stop();notice('麦克风已断开，请重新连接。')};
      const input=ctx.createMediaStreamSource(stream);
      this.node=new AudioWorkletNode(ctx,'along-capture');
      this.node.port.onmessage=({data})=>{
        if(this.on&&ticket===this.epoch&&data.generation===this.generation)this.frame(data.frame);
      };
      this.syncGate();
      input.connect(this.node);this.node.connect(ctx.destination);
      this.reset();this.on=true;
    }catch(e){
      if(ticket===this.epoch){
        this.stop();
        notice(e.name==='NotAllowedError'?'麦克风未获授权，请允许此网页和浏览器使用麦克风。也可用键盘输入。':'未能打开麦克风，请检查设备并使用 Chrome 或 Safari。');
      }
    }finally{clearTimeout(timeout);if(ticket===this.epoch){this.starting=false;draw()}}
  }
  stop(){
    if(candidate?.kind==='capture')interrupt();
    this.epoch++;this.starting=false;this.on=false;this.manual=false;
    this.stream?.getTracks().forEach(t=>{t.onended=null;t.stop()});this.stream=null;
    this.node?.disconnect();this.node=null;
    if(this.ctx&&this.ctx.state!=='closed')this.ctx.close().catch(()=>{});
    this.ctx=null;this.reset();draw();
  }
  frame(frame){
    if(this.blocked||modal.open||(!prefs.auto&&!this.manual&&practiceTarget===null))return;
    let sum=0;
    for(const x of frame)sum+=x*x;
    const rms=Math.sqrt(sum/frame.length)/32768;
    const threshold=Math.max(speaker.busy ? .024 : .009,Math.min(this.floor*3.1,.06));
    const sound=rms>threshold;
    if(!this.speaking&&rms<threshold)this.floor=.975*this.floor+.025*rms;
    $('next').style.setProperty('--level',Math.min(1,rms*15));
    if(!this.speaking){
      this.pre.push(frame);if(this.pre.length>10)this.pre.shift();
      this.hits=sound?this.hits+1:Math.max(0,this.hits-2);
      if(this.hits<(speaker.busy?6:3)&&!this.manual)return;
      this.speaking=true;this.frames=this.pre;this.voiced=this.hits;
      onSpeechStart();draw();
    }else{
      this.frames.push(frame);
      if(sound){this.silence=0;this.voiced++}else this.silence++;
    }
    const count=this.frames.length;
    if(!this.fetching&&count>35&&count%44===0&&this.voiced>6&&count<780){
      const part=this.part;
      this.fetching=true;
      api('asr/partial',this.buffer()).then(data=>{
        if(part===this.part&&this.speaking){this.partial=data.text;draw()}
      }).catch(()=>{}).finally(()=>{if(part===this.part)this.fetching=false});
    }
    const wait=/\b(and|because|but|uh|um|the|to|if|a|my|so|with)[.?!, ]*$|[因为然后我嗯呃的在][，。 ]*$/i.test(this.partial)?Math.max(prefs.delay,1550):prefs.delay;
    if(count>=1800||(!this.manual&&this.silence*32>=wait))this.finish();
  }
  buffer(){
    const out=new Int16Array(this.frames.length*512);
    this.frames.forEach((f,i)=>out.set(f,i*512));return out;
  }
  finish(){
    this.manual=false;
    if(!this.speaking){if(candidate?.kind==='capture')emptyInput();return}
    const audio=this.buffer(),valid=this.voiced>=4;
    this.reset();draw();
    if(valid)onAudio(audio);else emptyInput('没有听到完整的声音，请再试一次。');
  }
}
