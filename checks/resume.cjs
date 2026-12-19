// Run on an isolated test classroom. HTTP voice playback, scripted ASR and teacher.
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
assert(process.env.ALONG_TEST_URL,'Run .venv/bin/python checks/browser_tests.py resume');
(async()=>{
 const b=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']});
 try{
  const p=await b.newPage({viewport:{width:375,height:810}});
  p.setDefaultTimeout(7000);
  const asks=[],errors=[];
  let transcript='',hold;
  p.on('pageerror',e=>{errors.push(e.message);console.log(e.message)});
  await p.route('**/api/ask',async r=>{
    const req=r.request().postDataJSON();asks.push(req);
    if(req.text==='pending'&&asks.at(-2)?.text!=='pending')await new Promise(resolve=>hold=resolve);
    await r.fulfill({json:{say:[['Tell me about the last time you went to the coffee shop.','说说上次去咖啡店的经历。'],['What did you order this time?','你点了什么？']],tip:['表达','I ordered coffee.','我点了咖啡。','示例提示。']}}).catch(()=>{});
  });
  await p.route('**/api/asr',r=>transcript==='error'?r.fulfill({status:503,json:{error:'转写失败'}}):r.fulfill({json:{text:transcript}}));
  await p.goto(process.env.ALONG_TEST_URL);
  await p.waitForFunction(()=>syncReady&&service.token);
  const speak=async text=>{transcript=text;await p.evaluate(()=>onAudio(new Int16Array(4096)))};
  const playing=()=>p.waitForFunction(()=>speaker.audio?.currentTime>0&&!speaker.paused);
  await p.evaluate(()=>{prefs.voice='server';prefs.save=false;approved=true;ask('My trip')});
  await playing();
  await p.evaluate(()=>{window.wav=speaker.audio;onSpeechStart()});
  assert(await p.evaluate(()=>speaker.paused&&wav.paused&&!lesson.turns[0].cut));
  for(const text of ['','…','嗯，呃。','Um, hmm.','error']){
    await speak(text);
    assert(await p.evaluate(()=>speaker.audio===wav&&!wav.paused&&!speaker.paused&&!lesson.turns[0].cut));
  }
  await p.evaluate(()=>{onSpeechStart();mic.speaking=true;mic.voiced=3;mic.finish()});
  assert(await p.evaluate(()=>!speaker.paused&&!wav.paused));
  await p.click('#playpause');await speak('');assert(await p.evaluate(()=>speaker.paused));
  await p.click('#playpause');await p.click('#cut');
  assert(await p.isVisible('#continueAnswer'));
  await p.click('#continueAnswer');await playing();
  assert.deepEqual(await p.evaluate(()=>[lesson.turns.length,lesson.turns[0].say.length,lesson.turns[0].tip[0]]),[1,2,'表达']);
  await p.evaluate(()=>{speaker.audio.currentTime=speaker.audio.duration});
  await p.waitForFunction(()=>lesson.turns[0].heard===2&&speaker.audio?.currentTime>0);
  await p.click('#cut');await speak('Please continue.');await playing();
  assert.equal(await p.evaluate(()=>lesson.turns[0].heard),2);
  assert.equal(asks.length,1);
  console.log('PASS: exact audio recovery, short/noisy/failed ASR, manual pause, cut and same-sentence resume');
  await speak('Yes.');await playing();assert.equal(asks[1].text,'Yes.');
  await p.evaluate(()=>ask('pending'));
  await p.waitForTimeout(150);await p.evaluate(()=>onSpeechStart());hold();
  await p.waitForFunction(()=>active?.ready!==undefined&&!speaker.busy);
  await speak('uh');await playing();assert.equal(asks.length,3);
  await p.evaluate(()=>ask('next'));await playing();
  await p.evaluate(()=>ask('pending'));await p.waitForTimeout(150);
  await p.click('#cut');hold();await p.click('#continueAnswer');await playing();
  assert.equal(asks.length,6);assert.deepEqual(asks.at(-1).history,asks.at(-2).history);
  assert.equal(await p.evaluate(()=>lesson.turns.length),5);
  await p.click('#cut');await p.evaluate(()=>{resumePoint=null});await p.click('#continueAnswer');
  await p.waitForFunction(()=>lesson.turns.at(-1).heard===2);
  assert.equal(asks.at(-1).history.at(-1)[2],'已中断');
  assert.equal(await p.evaluate(()=>lesson.turns.length),5);
  assert.deepEqual(errors,[]);
  console.log('PASS: meaningful short answer, pending answer buffered, manual regeneration and contextual continuation');
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
