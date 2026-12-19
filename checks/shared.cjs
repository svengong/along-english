// Two independent browser profiles, one disposable Along server.
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
assert(process.env.ALONG_TEST_URL,'Run .venv/bin/python checks/browser_tests.py shared');
(async()=>{
 const url=process.env.ALONG_TEST_URL;
 const {phone}=await (await fetch(url+'api/status')).json();
 const browser=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio','--no-proxy-server']});
 const errors=[];
 try{
  const desktop=await browser.newPage();
  const mobile=await browser.newPage({isMobile:true,hasTouch:true,viewport:{width:375,height:810}});
  for(const p of [desktop,mobile]){
    p.on('pageerror',e=>{errors.push(e.message);console.log(e.message)});
    p.setDefaultTimeout(10000);
    await p.route('**/api/ask',r=>r.fulfill({json:{say:[['Thank you for the update.','谢谢你的消息。']],tip:null}}));
    await p.goto(p===desktop?url:phone);
    await p.waitForFunction(()=>syncReady);
    await p.evaluate(()=>{speaker.native=()=>true;speaker.one=async()=>true});
  }
  const synced=p=>p.waitForFunction(()=>!outbox.size&&!syncing&&!syncWarning);
  await desktop.evaluate(()=>{
    localStorage.setItem(storageKey,JSON.stringify({files:[{name:'old',text:'# Legacy\nOriginal file'}],selection:{profile:1,topic:0,source:1,focus:true}}));
    localStorage.setItem(prefKey,JSON.stringify({save:true}));
  });
  await desktop.reload();
  await desktop.waitForSelector('#doImport');
  assert.equal(await mobile.evaluate(()=>sources.length),0);
  await desktop.click('#doImport');await synced(desktop);
  await desktop.evaluate(()=>{speaker.native=()=>true;speaker.one=async()=>true});
  await desktop.click('#library');await desktop.click('#import');
  await desktop.fill('#markdown','# Design\n\n## Schema\nReview the design.');
  await desktop.click('#save');await desktop.click('#apply');await desktop.click('#speed');
  await desktop.click('#keyboard');await desktop.fill('#input','I need your advice.');await desktop.click('#send');
  assert(!await desktop.isVisible('#dialog'));
  await desktop.click('#lesson [data-fav]');await synced(desktop);
  await mobile.waitForFunction(()=>archive[0]?.turns[0].saved&&sources.length===2&&prefs.speed===.8);
  assert.deepEqual(await mobile.evaluate(()=>[selection.source,prefs.save,prefs.share,prefs.sharePhones,recordings.size]),[2,true,true,true,0]);
  await mobile.click('#history');await mobile.click('[data-resume="0"]');
  await mobile.click('#keyboard');await mobile.fill('#input','Second device');await mobile.click('#send');
  assert(!await mobile.isVisible('#dialog'));
  await mobile.waitForFunction(()=>lesson.turns[1]?.heard);await synced(mobile);
  await desktop.waitForFunction(()=>archive[0]?.turns.length===2);
  await desktop.fill('#input','First device');await desktop.click('#send');
  await desktop.waitForFunction(()=>archive.length===2);await synced(desktop);
  await mobile.waitForFunction(()=>archive.length===2);
  assert.deepEqual(await mobile.evaluate(()=>archive.map(l=>l.turns.at(-1).you).sort()),['First device','Second device']);
  await mobile.click('#history');await mobile.click('[data-remove="0"]');await mobile.click('[data-remove="0"]');
  await synced(mobile);await desktop.waitForFunction(()=>archive.length===1);
  await desktop.click('#history');await synced(desktop);
  await mobile.reload();await mobile.waitForFunction(()=>syncReady);
  assert.deepEqual(await mobile.evaluate(()=>[archive.length,sources.length,archive[0].turns.at(-1).you]),[1,2,'Second device']);
  await desktop.click('#dismiss');
  await desktop.route('**/api/sync',r=>r.abort());
  await desktop.evaluate(()=>{prefs.zh=false;storePrefs();selection.profile=2;saveSettings()});
  await desktop.waitForFunction(()=>syncWarning&&outbox.size===2);
  await mobile.click('#library');await mobile.click('[data-scene="1"]');await mobile.click('#edit');
  await mobile.click('#remove');await mobile.click('#remove');await mobile.click('#apply');
  await mobile.click('#speed');await synced(mobile);
  await desktop.unroute('**/api/sync');
  await desktop.evaluate(()=>syncClassroom());await synced(desktop);
  await mobile.waitForFunction(()=>!prefs.zh);
  for(const page of [desktop,mobile]){
    assert.deepEqual(await page.evaluate(()=>[sources.map(f=>f.lib.name),prefs.speed,prefs.zh]),[['Design'],1.2,false]);
  }
  console.log('PASS: offline edits retry, distinct preferences merge, deleted source stays deleted');
  await desktop.click('#options');
  const switches=['#share','#sharePhones','#saveHistory'];
  for(const id of switches){
    assert(await desktop.isChecked(id));
    await desktop.uncheck(id);
  }
  await desktop.click('#savePrefs');await synced(desktop);
  await mobile.reload();await mobile.waitForFunction(()=>syncReady);
  await mobile.click('#options');
  for(const id of switches)assert(!await mobile.isChecked(id));
  await mobile.click('#dismiss');
  await desktop.evaluate(()=>selectLesson());
  await desktop.click('#keyboard');await desktop.fill('#input','Private practice');await desktop.click('#send');
  await desktop.waitForFunction(()=>lesson.turns[0]?.heard);await synced(desktop);
  await mobile.waitForFunction(()=>!prefs.save&&!prefs.share&&!prefs.sharePhones);
  await desktop.route('**/api/asr*',r=>r.fulfill({json:{text:'Private speech',phones:'test'}}));
  const voice=desktop.waitForRequest(r=>r.url().includes('/api/asr'));
  const prompt=desktop.waitForRequest('**/api/ask');
  await desktop.evaluate(()=>onAudio(new Int16Array(16000)));
  assert.equal(new URL((await voice).url()).search,'');
  const request=(await prompt).postDataJSON();
  assert(!request.phones&&!request.sharePhones&&!request.context&&!request.share);
  await desktop.waitForFunction(()=>lesson.turns[1]?.heard);
  console.log('PASS: practice switches are on by default, synced across devices and respected when disabled');
  await mobile.evaluate(()=>{prefs.save=true;storePrefs()});await synced(mobile);
  await desktop.waitForFunction(()=>prefs.save);
  await desktop.click('#end');await synced(desktop);
  assert.equal(await desktop.evaluate(()=>archive.length),1);
  console.log('PASS: a shared preference cannot retroactively publish an unsaved lesson');
  assert.deepEqual(errors,[]);
  console.log('PASS: legacy import, LAN profiles share library, selection, settings, favorite, history, fork and delete. No practice dialog.');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
