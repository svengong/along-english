// Split raw text before escaping so entities never become clickable words.
function wordHTML(text){
  return text.split(/([A-Za-z]+(?:['’-][A-Za-z]+)*)/g).map((part,i)=>
    i%2&&part.length<=64?'<button type="button" class="word" lang="en" title="查词并听发音">'+escaped(part)+'</button>':escaped(part)).join('');
}

let lookupCard=null;
function stopPronunciation(card){
  card.playId++;
  if(card.audio){
    card.audio.pause();
    card.audio=null;
    mic.playbackChanged(false);
  }
}
function closeLookup(resume=true){
  const card=lookupCard;
  if(!card)return;
  lookupCard=null;
  stopPronunciation(card);
  card.target.classList.remove('chosen');
  card.box.remove();
  if(resume&&card.resume&&speaker.paused&&speaker.seq===card.seq)speaker.pause();
}
function locateWord(){
  if(!lookupCard)return;
  const {box,target}=lookupCard;
  if(!target.isConnected){closeLookup();return}
  const r=target.getBoundingClientRect(),w=box.offsetWidth,h=box.offsetHeight;
  const clamp=(n,max)=>Math.max(10,Math.min(n,max-10));
  box.style.left=clamp((r.left+r.right-w)/2,innerWidth-w)+'px';
  box.style.top=clamp(r.bottom+h+20<innerHeight?r.bottom+9:r.top-h-9,innerHeight-h)+'px';
}
async function pronounce(card){
  stopPronunciation(card);
  const id=card.playId;
  const valid=()=>card===lookupCard&&id===card.playId;
  const btn=card.box.querySelector('.listen');
  btn.classList.add('playing');
  btn.title='正在朗读';
  // A local WAV can play independently while native speech synthesis is paused.
  const src=await speaker.sound(card.word.replaceAll('’',"'"));
  if(!valid())return;
  function finish(ok){
    if(!valid())return;
    stopPronunciation(card);
    btn.classList.remove('playing');
    btn.title='再听一次';
    if(!ok){
      btn.title='播放失败，点此重试';
      card.box.querySelector('.soundError').textContent='播放失败，请重试。';
    }
  }
  card.box.querySelector('.soundError').textContent='';
  if(!src){speaker.cache.delete(card.word.replaceAll('’',"'"));finish(false);return}
  const audio=card.audio=new Audio(src);
  audio.playbackRate=Math.min(1,prefs.speed);
  audio.onended=()=>finish(true);
  audio.onerror=()=>finish(false);
  mic.playbackChanged(true);
  try{await audio.play()}catch{finish(false)}
}
async function loadWord(card,online){
  const {box,word}=card;
  const content=box.querySelector(online?'.remote':'.local');
  const more=box.querySelector('.online');
  more.disabled=true;
  content.textContent=online?'正在补查…':'正在查词…';
  try{
    const result=await api('word',{word,online});
    if(lookupCard!==card)return;
    const term=!online&&material(selection)?.terms.find(([key])=>key.toLowerCase()===word.toLowerCase());
    const ipa=result.ipa?(result.us?'美式  ':'')+result.ipa:'';
    const meaning=result.meaning||'';
    content.innerHTML=(ipa?'<div class="ipa">'+escaped(ipa)+'</div>':'')+
      (term?'<div class="glossary">本课 · '+escaped(term[1])+'</div>':'')+
      (meaning?'<div class="meaning">'+escaped(meaning)+'</div>':'')+
      (!ipa?'<small>'+(online?'开放词典暂无音标':'本机暂无音标，可在线补查')+'</small>':'');
    if(online){
      more.hidden=true;
      if(ipa||meaning){
        const link=document.createElement('a');
        link.href='https://en.wiktionary.org/wiki/'+encodeURIComponent(word.toLowerCase());
        link.target='_blank';link.rel='noopener noreferrer';
        link.textContent='Wiktionary · Free Dictionary API · CC BY-SA';
        content.append(link);
      }
    }
  }catch(e){content.textContent=e.message}
  finally{more.disabled=false;locateWord()}
}
function openWord(target){
  const resume=lookupCard?.resume||speaker.busy&&!speaker.paused;
  closeLookup(false);stopMine();
  if(speaker.busy&&!speaker.paused)speaker.pause();
  const box=document.createElement('div'),word=target.textContent;
  box.className='wordCard';
  box.setAttribute('role','dialog');
  box.setAttribute('aria-label',word+' 查词');
  box.setAttribute('popover','manual');
  box.innerHTML='<div class="wordHead"><strong lang="en">'+escaped(word)+'</strong>'+
    '<button class="listen" aria-label="重听单词">'+icon('audio')+'</button>'+
    '<button class="exitWord" aria-label="关闭查词">'+icon('close')+'</button></div>'+
    '<small class="soundError"></small><div class="local" aria-live="polite"></div>'+
    '<div class="remote" aria-live="polite"></div>'+
    '<button class="online">在线补查 · 仅发送这个词</button>';
  target.classList.add('chosen');
  (modal.open?modal:document.body).append(box);
  box.showPopover?.();
  const card=lookupCard={box,target,word,resume,seq:speaker.seq,playId:0};
  box.querySelector('.listen').onclick=()=>pronounce(card);
  box.querySelector('.exitWord').onclick=()=>closeLookup();
  box.querySelector('.online').onclick=()=>loadWord(card,true);
  locateWord();pronounce(card);loadWord(card,false);
}
document.addEventListener('click',e=>{
  const target=e.target.closest('.word');
  if(target){
    e.stopImmediatePropagation();
    openWord(target);
  }else if(lookupCard&&!lookupCard.box.contains(e.target))closeLookup(!e.target.closest('#playpause,#cut'));
},true);
document.addEventListener('keydown',e=>{
  if(!lookupCard||e.key!=='Escape')return;
  e.preventDefault();e.stopImmediatePropagation();
  const target=lookupCard.target;
  closeLookup();target.focus({preventScroll:true});
},true);
window.addEventListener('resize',locateWord);
document.addEventListener('scroll',e=>{
  if(lookupCard&&!lookupCard.box.contains(e.target))locateWord();
},true);
