// Run from the Mac over its actual LAN address. No microphone, no live LLM.
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
assert(process.env.ALONG_TEST_URL,'Run .venv/bin/python checks/browser_tests.py lan');
const path=process.argv[2];
(async()=>{
 const local=process.env.ALONG_TEST_URL.replace(/\/$/,'');
 const state=await (await fetch(local+'/api/status')).json();
 assert(state.phone);
 assert.match(await (await fetch(local+'/phone.svg')).text(),/<svg/);
 const lan=state.phone;
 const browser=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio','--no-proxy-server']});
 try{
  const p=await browser.newPage({isMobile:true,hasTouch:true,viewport:{width:390,height:844}});
  const errors=[],requests=[];
  p.on('pageerror',e=>{errors.push(e.message); console.log(e.message)});
  p.setDefaultTimeout(12000);
  const shot=async name=>{if(path)await p.screenshot({path:path+'/'+name+'.png'})};
  await p.route('**/api/ask',route=>{
    requests.push(route.request().postDataJSON());
    return route.fulfill({json:{say:[['Would you like a coffee to go?','想要外带咖啡吗？']],tip:null}});
  });
  await p.goto(lan);
  await p.waitForFunction(()=>service.asr==='ready'&&service.models?.length);
  assert.deepEqual(await p.evaluate(()=>[window.isSecureContext,canListen(),service.phone]),[false,false,'']);
  const audio=await p.evaluate(async()=>Array.from(new Uint8Array(await (await api('voice',{text:'I would like to order a coffee, please.'},true)).arrayBuffer())));
  await shot('lan-home');
  await p.click('#next');await p.waitForSelector('.phoneSetup');await p.click('#dismiss');
  const choose=p.waitForEvent('filechooser');
  await p.click('#clip');
  assert(!await p.isVisible('#dialog'));
  await (await choose).setFiles({name:'coffee.wav',mimeType:'audio/wav',buffer:Buffer.from(audio)});
  await p.waitForFunction(()=>lesson.turns[0]?.heard>0&&!speaker.busy);
  assert.match(requests[0].text,/coffee/i);
  await p.click('#history');await p.fill('#findLesson','coffee');await p.waitForSelector('[data-resume="0"]');
  await shot('lan-history');
  await p.click('#onlySaved');assert.equal(await p.locator('.historyItem').count(),0);
  await p.click('#onlySaved');await p.click('[data-resume="0"]');
  await p.click('#options');await p.waitForFunction(()=>!document.querySelector('#savePrefs').disabled);
  await shot('lan-settings');
  await p.click('#auto');assert(await p.isDisabled('#pref-delay'));await p.click('#savePrefs');
  await p.click('#library');await p.click('[data-profile="2"]');await p.click('#demo');
  await p.selectOption('#topicSelect','1');
  await shot('lan-library');
  for(const w of [320,375,430,768]){
    await p.setViewportSize({width:w,height:750});
    assert(await p.evaluate(()=>document.body.scrollWidth<=innerWidth&&document.querySelector('.sceneDetail').scrollWidth<=document.querySelector('.sceneDetail').clientWidth+1&&document.querySelector('#apply').getBoundingClientRect().bottom<=innerHeight+1));
  }
  await p.click('#apply');
  await p.click('#keyboard');await p.fill('#input','How do you say hello?');await p.click('#send');assert(!await p.isVisible('#dialog'));
  await p.waitForFunction(()=>lesson.turns[0]?.heard);
  assert(requests[1].share);assert.match(requests[1].context,/订单平台/);
  await p.click('#options');await p.click('.preferencesPanel details summary');
  assert.match(await p.innerText('.preferencesPanel .scope'),/订单/);
  await p.setViewportSize({width:320,height:640});
  await p.uncheck('#share');
  assert(await p.evaluate(()=>document.querySelector('.paneScroll').scrollWidth<=document.querySelector('.paneScroll').clientWidth+1&&$('savePrefs').getBoundingClientRect().bottom<=innerHeight));
  await p.click('#savePrefs');
  await p.fill('#input','And tomorrow?');await p.click('#send');
  await p.waitForFunction(()=>lesson.turns[1]?.heard);
  assert(!requests[2].context&&!requests[2].share);
  assert.deepEqual(errors,[]);
  console.log('PASS LAN HTTP, QR, upload audio → ASR, text, history, favorite filter, library and preferences',lan);
  const desktop=await browser.newPage({viewport:{width:1250,height:820}});
  await desktop.goto(local);
  await desktop.click('#phone');await desktop.waitForFunction(()=>document.querySelector('.phoneLink img')?.naturalWidth);
  await shotDesktop('phone');
  async function shotDesktop(name){if(path)await desktop.screenshot({path:path+'/'+name+'.png'})}
  await desktop.click('#dismiss');await desktop.click('#options');await desktop.waitForFunction(()=>!document.querySelector('#savePrefs').disabled);
  await shotDesktop('settings');await desktop.click('#dismiss');await desktop.click('#library');assert.equal(await desktop.getAttribute('#demo','aria-pressed'),'true');await shotDesktop('library');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
