const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const url=process.env.ALONG_TEST_URL;
assert(url,'Run .venv/bin/python checks/browser_tests.py scenes');
(async()=>{
 const b=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']});
 try{
  const p=await b.newPage({viewport:{width:1350,height:880}});
  const errors=[],calls=[],requests=[];
  p.setDefaultTimeout(7000);
  p.on('pageerror',e=>{errors.push(e.message);console.log(e.message)});
  const shot=async name=>{if(process.env.ALONG_PREVIEWS)await p.screenshot({path:process.env.ALONG_PREVIEWS+'/'+name+'.png'})};
  await p.route('**/api/scene',r=>{
   calls.push(r.request().postDataJSON());
   return r.fulfill({json:{review:calls.at(-1).project?{files:['main.py'],total:1,full:1}:null,markdown:'# 物流产品评审\n学员：产品经理\n老师：客户代表\n目标：协商延期订单的展示方式\n试点阶段只有两家店。\n## 需求评审\n提问：Which orders come first? | 哪些订单优先？\n术语：shipment | 货物\n## 发布计划\n提问：When could we ship the update? | 什么时候可以发布？\n表达：We need two more days. | 还需要两天。'}});
  });
  await p.route('**/api/ask',r=>{
   requests.push(r.request().postDataJSON());
   return r.fulfill({json:{say:[['We could release it next week.','我们可以下周发布。']],tip:requests.length%2?['表达','Could we move it to Friday?','可以改到周五吗？','委婉地提出改期建议。']:null}});
  });
  const click=id=>p.click('#'+id);
  await p.goto(url);
  await p.waitForFunction(()=>syncReady&&service.token);
  assert(await p.evaluate(()=>['context','history','options'].every(id=>$(id).closest('header'))));
  for(const close of ['dismiss','Escape','apply','dismiss']){
    await click('context');assert.equal(await p.locator('[data-profile]').count(),3);
    if(close==='Escape')await p.keyboard.press('Escape');else await click(close);
  }
  await click('library');await click('import');
  const project=require('node:fs').mkdtempSync(require('node:path').join(process.env.ALONG_DATA_DIR,'sample-'));
  require('node:fs').writeFileSync(project+'/main.py','def local_rule(): return 53');
  await p.fill('#markdown',project);await click('generate');
  await p.waitForFunction(()=>$('editorLabel').textContent.includes('确认'));
  assert.equal(calls.length,0);
  assert.equal(await p.inputValue('#markdown').then(v=>v.includes('local_rule')),false);
  assert.equal(await p.innerText('#generate'),'确认分析源码');
  assert.equal(await p.textContent('#fileList'),'main.py');
  await click('useCode');assert.equal(await p.innerText('#generate'),'确认并生成');
  await click('generate');await p.waitForSelector('#save');
  assert(!calls.pop().project);
  await click('prevSource');await click('useCode');
  await p.fill('#markdown','订单系统，评审需求。');await click('generate');
  await p.waitForSelector('#save');assert.equal(calls.length,1);
  assert.equal(calls[0].text,'订单系统，评审需求。');assert.equal(calls[0].consent,true);
  assert.equal(calls[0].project.path,project);assert.equal(calls[0].project.allowCode,true);
  assert.match(await p.innerText('#fileCount'),/已发送 1/);
  await shot('scene-editor');await click('save');
  assert(!JSON.stringify(await p.evaluate(()=>sources)).includes(project));
  await p.selectOption('#topicSelect','1');await shot('scene-picker');
  assert.equal(await p.locator('[data-scene]').count(),1);
  await click('edit');await click('backSettings');await click('apply');
  assert.equal(await p.innerText('#profile'),'物流产品评审');
  await p.evaluate(()=>{speaker.native=()=>true;speaker.one=async()=>true});
  await click('keyboard');await p.fill('#input','Can we release next week?');await click('send');
  assert(!await p.isVisible('#dialog'));await p.waitForSelector('#lesson [data-fav]');
  assert(requests[0].share);assert.match(requests[0].context,/客户代表/);assert.match(requests[0].context,/发布计划/);assert.doesNotMatch(requests[0].context,/Which orders/);
  await click('untyp');
  const ask=async n=>{await p.evaluate(n=>ask('Update '+n),n);await p.waitForFunction(()=>!active&&!speaker.busy)};
  for(let i=1;i<9;i++)await ask(i);
  assert.equal(await p.locator('#lesson .note').count(),9);
  await shot('scene-notes');
  await p.evaluate(()=>{$('lesson').scrollTop=400});
  const pos=()=>p.locator('[data-note="6"]').evaluate(e=>e.getBoundingClientRect().top);
  const before=await pos();await ask(9);assert(Math.abs(await pos()-before)<2);
  await p.click('#lesson [data-fav="2"]');assert(await p.evaluate(()=>lesson.turns[2].saved));
  for(const width of [320,375,430,768,980]){
    await p.setViewportSize({width,height:775});
    assert(await p.evaluate(()=>document.body.scrollWidth<=innerWidth&&$('context').getBoundingClientRect().width>25));
    await click('context');await p.waitForSelector('#apply');
    if(width===375)await shot('scene-mobile');
    assert(await p.evaluate(()=>$('apply').getBoundingClientRect().bottom<=innerHeight&&document.querySelector('.sceneDetail').scrollWidth<=document.querySelector('.sceneDetail').clientWidth+1));
    await click('dismiss');
  }
  assert.deepEqual(errors,[]);
  console.log('PASS: open, reopen, preview, generate, edit, consent, 10 notes, scroll anchor, favorites and 5 widths');
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
