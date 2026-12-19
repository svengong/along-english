// Browser smoke test: real ACP menus, local dictionary and WAV. No LLM prompt.
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
assert(process.env.ALONG_TEST_URL,'Run .venv/bin/python checks/browser_tests.py words');
(async()=>{
 const b=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']});
 try{
  const p=await b.newPage({viewport:{width:1220,height:810}});
  p.setDefaultTimeout(9000);
  const asks=[],errors=[],words=[];
  p.on('pageerror',e=>{errors.push(e);console.log(e.message)});
  p.on('request',r=>{if(r.url().endsWith('/api/word'))words.push(r.postDataJSON())});
  await p.route('**/api/ask',route=>{
    asks.push(route.request().postDataJSON());
    if(asks.length===2)return route.fulfill({status:402,json:{error:'余额不足'}});
    return route.fulfill({json:{say:[["You're ready for the next deployment.","你准备好下一次部署了。"],["How did the test go?","测试结果如何？"]],tip:null}});
  });
  const shot=async name=>{if(process.argv[2])await p.screenshot({path:process.argv[2]+'/'+name+'.png'})};
  await p.goto(process.env.ALONG_TEST_URL);
  await p.waitForFunction(()=>service.models?.length);
  await p.locator('#sample .word').first().hover();
  assert.equal(words.length,0);
  await p.locator('#sample .word').first().click();
  await p.waitForFunction(()=>lookupCard?.audio?.currentTime>0&&mic.blocked);
  await p.waitForSelector('.wordCard .ipa');
  assert.match(await p.innerText('.wordCard'),/怎样/);
  assert.deepEqual(words,[{word:'How',online:false}]);
  await shot('card');
  if(process.env.ALONG_ONLINE){
    await p.click('.online');await p.waitForSelector('.remote .ipa');
    assert.deepEqual(words.at(-1),{word:'How',online:true});
  }
  await p.click('.listen');
  await p.waitForFunction(()=>lookupCard?.audio?.currentTime>0);
  await p.keyboard.press('Escape');
  assert.equal(await p.locator('.wordCard').count(),0);
  await p.click('#options');await p.waitForFunction(()=>!document.getElementById('savePrefs').disabled);
  await shot('settings');
  const defaults=await p.inputValue('#pref-model');
  assert.equal(await p.inputValue('#pref-effort'),await p.evaluate(()=>prefs.effort));
  const other=await p.evaluate(()=>Array.from(document.querySelectorAll('#pref-model option'))[1]?.value);
  if(other){
    await p.selectOption('#pref-model',other);
    await p.waitForFunction(()=>!document.getElementById('savePrefs').disabled);
    assert.equal(await p.inputValue('#pref-model'),other);
    assert.doesNotMatch(await p.innerText('#modelHint'),/失败|超时/);
  }
  await p.selectOption('#pref-model',defaults);
  await p.selectOption('#pref-effort','low');await p.selectOption('#pref-voice','server');
  await p.click('#savePrefs');await p.reload();
  await p.waitForFunction(()=>service.models?.length);
  await p.click('#options');await p.waitForFunction(()=>!document.getElementById('savePrefs').disabled);assert.equal(await p.inputValue('#pref-effort'),'low');await p.click('#dismiss');
  await p.click('#keyboard');await p.fill('#input','Coffee, please.');await p.click('#send');await p.click('#agree');
  await p.waitForFunction(()=>speaker.audio?.currentTime>0);
  assert.equal(asks[0].model,defaults);assert.equal(asks[0].effort,'low');
  await p.locator('.speech .word').first().click();
  await p.waitForFunction(()=>speaker.paused&&lookupCard?.audio?.currentTime>0&&mic.blocked);
  assert.equal(words.at(-1).word,"You're");
  await p.click('.exitWord');
  await p.waitForFunction(()=>!speaker.busy&&lesson.turns[0].heard===2);
  assert.equal(asks.length,1);
  await p.setViewportSize({width:390,height:844});
  await p.locator('.mine .word').first().click();
  await p.waitForSelector('.wordCard .ipa');await shot('mobile');
  const rect=await p.locator('.wordCard').boundingBox();
  assert(rect.x>=0&&rect.x+rect.width<=390&&rect.y>=0&&rect.y+rect.height<=844);
  await p.click('.exitWord');await p.click('#notesBtn');
  await p.locator('#lesson .word').first().click();
  await p.waitForSelector('.wordCard .ipa');await p.keyboard.press('Escape');
  assert.equal(await p.isVisible('#side'),true);
  await p.click('#hideNotes');
  if(other){
    await p.fill('#input','Another coffee');await p.click('#send');
    await p.waitForSelector('#retry');
    await p.click('#options');await p.waitForFunction(()=>!document.getElementById('savePrefs').disabled);await p.selectOption('#pref-model',other);
    await p.click('#savePrefs');await p.click('#retry');
    await p.waitForSelector('#agree');assert.equal(asks.length,2);
    await p.click('#agree');await p.waitForFunction(()=>lesson.turns[1]?.heard);
    assert.equal(asks[2].model,other);
    assert.equal(asks[2].text,asks[1].text);
    assert.equal(asks[2].share,false);
    assert.equal(await p.evaluate(()=>lesson.turns.length),2);
    console.log('PASS: retry with changed DSH model only after consent');
  }
  assert.deepEqual(errors,[]);
  console.log('PASS: DSH menu and effort, word lookup, WAV, pause/resume, mobile, notes',words);
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
