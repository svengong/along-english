// Real model listings, isolated preference storage and no model inference.
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
assert(process.env.ALONG_TEST_URL,'Run .venv/bin/python checks/browser_tests.py magpie');
(async()=>{
 const b=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']});
 try{
  const p=await b.newPage({viewport:{width:1280,height:870}});
  p.setDefaultTimeout(10000);
  const errors=[],requests=[];
  p.on('pageerror',e=>errors.push(e));
  p.on('request',r=>{if(/api\/(models|efforts|ask)$/.test(r.url()))requests.push(r.url().split('/').at(-1))});
  const gateway=(await (await fetch('http://127.0.0.1:3425/v1/models')).json()).data;
  const source=(await (await fetch('http://127.0.0.1:8889/v1/models')).json()).data;
  const local=source.find(m=>m.id.startsWith('dealignai/Qwen4-35B-A3B-'));
  const id='splash/'+local.id;
  const ready=()=>p.waitForFunction(()=>!document.querySelector('#savePrefs')?.disabled&&document.querySelector('#pref-model option'));
  const menu=async()=>{await p.click('#options');await ready()};
  await p.goto(process.env.ALONG_TEST_URL);
  await menu();
  const models=await p.locator('#pref-model option').evaluateAll(rows=>rows.map(row=>row.value));
  assert.deepEqual(models.slice().sort(),gateway.map(m=>m.id).sort());
  assert.equal(await p.inputValue('#pref-model'),'deepseek/deepseek-flash');
  await p.selectOption('#pref-model',id);
  assert.deepEqual(await p.locator('#pref-effort option').evaluateAll(rows=>rows.map(row=>row.value).filter(Boolean)),local.reasoning.efforts);
  assert.match(await p.innerText('#pref-effort'),/默认 · high/);
  await p.selectOption('#pref-effort','xhigh');
  await p.click('#refreshModels');await ready();
  assert.equal(await p.inputValue('#pref-model'),id);
  assert.equal(await p.inputValue('#pref-effort'),'xhigh');
  if(process.argv[2])await p.screenshot({path:process.argv[2]+'/magpie.png'});
  await p.click('#savePrefs');await p.reload();await menu();
  assert.equal(await p.inputValue('#pref-model'),id);
  assert.equal(await p.inputValue('#pref-effort'),'xhigh');
  await p.click('#dismiss');
  await p.evaluate(()=>{prefs.model='splash/removed';prefs.effort='xhigh';storePrefs()});
  await p.reload();await menu();
  assert.equal(await p.inputValue('#pref-model'),'');
  assert.match(await p.innerText('#modelHint'),/重新选择/);
  assert.deepEqual(requests,['models','models','models','models']);
  assert.deepEqual(errors,[]);
  console.log('PASS: all',models.length,'Magpie IDs, Splash levels, refresh, persistence and missing model');
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
