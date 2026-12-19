// UI reliability checks. Fake teacher replies and fast speech clock; real browser state and HTTP TTS.
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
assert(process.env.ALONG_TEST_URL,'Run .venv/bin/python checks/browser_tests.py sustained');
const dir=process.argv[2];
(async()=>{
 const b=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']});
 try{
  const p=await b.newPage({viewport:{width:390,height:844}});
  p.setDefaultTimeout(8000);
  const calls=[],errors=[];
  p.on('pageerror',e=>{errors.push(e);console.log(e.message)});
  await p.route('**/api/ask',async route=>{
    const body=route.request().postDataJSON();
    calls.push(body);
    const n=calls.length;
    if(body.text==='delayed')await new Promise(r=>setTimeout(r,900));
    if(body.text==='retry'&&calls.at(-2)?.text!=='retry'){
      return route.fulfill({status:402,json:{error:'DeepSeek API 余额不足，请补充余额后重试。'}});
    }
    await route.fulfill({json:{say:[['Thanks for that update '+n+'.','谢谢你的消息。'],['What should we do next?','下一步呢？']],tip:null}}).catch(()=>{});
  });
  await p.goto(process.env.ALONG_TEST_URL);
  const click=id=>p.click('#'+id);
  await click('context');await p.click('[data-profile="2"]');await click('demo');
  await p.selectOption('#topicSelect','1');await click('apply');
  await click('options');await click('share');await click('savePrefs');
  await click('keyboard');await p.fill('#input','Not authorized to use the selected document');await click('send');assert(!await p.isVisible('#dialog'));
  await p.waitForFunction(()=>speaker.busy&&lesson.turns.at(-1).heard===1);
  assert.equal(calls[0].context,'');assert.equal(calls[0].share,false);
  await click('cut');await click('untyp');
  assert.equal(await p.evaluate(()=>speechSynthesis.speaking),false);
  await p.evaluate(()=>prefs.voice='server');
  await p.click('[data-replay="0"]');await p.waitForFunction(()=>speaker.audio&&speaker.audio.currentTime>0);
  await p.evaluate(()=>window.lastAudio=speaker.audio);
  await click('playpause');assert.equal(await p.evaluate(()=>lastAudio.paused),true);
  await click('playpause');await click('cut');assert.equal(await p.evaluate(()=>lastAudio.paused),true);
  await p.evaluate(()=>{speaker.native=()=>true;speaker.one=async()=>true;ask('delayed')});
  await p.waitForTimeout(100);await p.evaluate(()=>ask('retry'));
  await p.waitForSelector('#retry');
  assert.match(await p.textContent('#status'),/余额不足/);
  await click('retry');await p.waitForFunction(()=>!active&&!speaker.busy);
  assert.equal(calls.at(-1).text,'retry');
  assert.doesNotMatch(await p.textContent('#status'),/余额不足/);
  for(let i=0;i<50;i++){
    await p.evaluate(n=>ask('Hello from round '+n),i);
    await p.waitForFunction(()=>!active&&!speaker.busy);
  }
  assert.equal(await p.evaluate(()=>lesson.turns.length),53);
  assert.equal(await p.evaluate(()=>lesson.turns[1].say.length),0);
  assert.equal(await p.evaluate(()=>lesson.turns[0].say.length),1);
  assert(calls.every(c=>!c.context));
  assert(calls.at(-1).history.length<=16);
  await p.waitForTimeout(400);await p.screenshot({path:dir+'/mobile-stress.png'});
  await click('end');await click('dismiss');await p.reload();await click('history');await p.click('[data-resume="0"]');
  assert.equal(await p.evaluate(()=>lesson.turns.length),53);
  console.log('UI: 50 sequential turns, interruption of browser & server voices, late response, retry, restore, no-share checks passed');
  assert.equal(errors.length,0);
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
