// Simulate speaker leakage into a real AudioWorklet. No microphone permission,
// model call, physical speaker or external audio capture is needed.
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
assert(process.env.ALONG_TEST_URL,'Run .venv/bin/python checks/browser_tests.py echo');
(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']});
  try{
    const p=await browser.newPage();
    p.setDefaultTimeout(12000);
    const teacher='How was your trip to London last week?';
    const ask=[],asr=[],errors=[],messages=[];
    p.on('pageerror',e=>errors.push(e.message));
    p.on('request',r=>{if(r.url().includes('/api/asr'))asr.push(r.url())});
    await p.route('**/api/ask',route=>{
      messages.push(route.request().postDataJSON());
      ask.push(messages.at(-1).text);
      return route.fulfill({json:{say:[[teacher,'上周的伦敦之行怎么样？']],tip:null}});
    });
    await p.addInitScript(()=>{
      navigator.mediaDevices.getUserMedia=async()=>{
        const ctx=window.inputCtx=new AudioContext();
        const dest=window.dest=ctx.createMediaStreamDestination();
        window.inject=(buffer,loop=false)=>{
          const source=ctx.createBufferSource();source.buffer=buffer;source.loop=loop;
          source.connect(dest);source.start();return source;
        };
        return dest.stream;
      };
    });
    await p.goto(process.env.ALONG_TEST_URL);
    await p.waitForFunction(()=>service.asr==='ready');
    await p.evaluate(async text=>{
      // Existing profiles with auto enabled should be protected on upgrade too.
      prefs.voice='server';prefs.auto=true;prefs.delay=600;
      const load=async t=>new AudioContext().decodeAudioData(await (await api('voice',{text:t},true)).arrayBuffer());
      window.echo=await load(text);
      window.learner=await load('I would like to order a coffee, please.');
    },teacher);
    const click=id=>p.click('#'+id);
    await click('next');
    const phonetic=await p.locator('#sharePhones').count();
    if(phonetic){
      assert(!await p.isChecked('#sharePhones'));
      await click('sharePhones');
    }
    await click('agree');
    await p.waitForFunction(()=>speaker.audio?.currentTime>0&&mic.blocked);
    await p.evaluate(()=>{window.leak=inject(echo,true)});
    await p.waitForFunction(()=>!speaker.busy);
    await p.waitForTimeout(140);
    await p.evaluate(()=>leak.stop());
    await p.waitForTimeout(1100);
    assert.deepEqual(ask,['']);assert.deepEqual(asr,[]);
    assert.deepEqual(await p.evaluate(()=>[mic.on,mic.blocked,mic.speaking,lesson.turns[0].cut]),[true,false,false,undefined]);
    console.log('PASS: teacher WAV and tail never reached ASR');
    await p.locator('.speech .word').first().click();
    await p.waitForFunction(()=>lookupCard?.audio?.currentTime>0&&mic.blocked);
    await p.evaluate(()=>{window.leak=inject(echo,true)});
    await p.waitForFunction(()=>!lookupCard.audio);
    await p.waitForTimeout(100);await p.evaluate(()=>leak.stop());
    await p.waitForFunction(()=>!mic.blocked);
    await p.waitForTimeout(750);
    assert.deepEqual(ask,['']);assert.deepEqual(asr,[]);
    await p.click('.exitWord');
    console.log('PASS: isolated word pronunciation and tail never reached ASR');
    await p.evaluate(()=>{inject(learner)});
    await p.waitForFunction(()=>lesson.turns.length===2&&speaker.audio?.currentTime>0);
    assert.match(ask[1],/coffee/i);
    assert(!messages[0].phones);
    if(phonetic){
      assert(messages[1].sharePhones&&messages[1].phones.length>5);
      assert(!await p.evaluate(()=>JSON.stringify(lesson).includes('phones')));
      console.log('PASS: optional acoustic evidence sent for this turn and excluded from history');
    }
    console.log('PASS: live local ASR recognized the next learner sentence',ask[1]);
    await click('playpause');await p.waitForFunction(()=>!mic.blocked);
    await click('playpause');await p.waitForFunction(()=>mic.blocked);
    await p.keyboard.press('Space');
    await p.waitForFunction(()=>!speaker.busy&&!mic.blocked);
    assert.equal(await p.evaluate(()=>mic.on),true);
    console.log('PASS: pause, resume, space to interrupt and automatic recovery');
    const before=asr.length;
    await p.evaluate(()=>{prefs.voice='';replay(0)});
    await p.waitForFunction(()=>mic.blocked&&speaker.busy);
    const backend=await p.evaluate(()=>{window.leak=inject(echo,true);return speaker.speech?'speechSynthesis':'WAV'});
    await p.waitForTimeout(700);await click('cut');
    await p.waitForTimeout(120);await p.evaluate(()=>leak.stop());await p.waitForTimeout(850);
    assert.equal(asr.length,before);assert.equal(ask.length,2);
    console.log('PASS: replay and button interrupt, no echo via',backend);
    await click('options');await click('headphones');await click('savePrefs');
    await click('next');await p.waitForFunction(()=>mic.on);
    await p.evaluate(()=>replay(0));
    await p.waitForFunction(()=>speaker.busy&&!mic.blocked);
    await p.evaluate(()=>{inject(learner)});
    await p.waitForFunction(()=>mic.speaking&&speaker.paused&&!speaker.audible,null,{timeout:1800});
    await p.waitForFunction(()=>lesson.turns.length===3);
    assert.match(ask[2],/coffee/i);
    console.log('PASS: headphones still support voice interruption');
    await click('end');assert.deepEqual(errors,[]);
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
