// Real HTTPS on the Mac LAN. No OS trust changes, physical audio or model traffic.
const {chromium,devices}=require('playwright-core');
const assert=require('node:assert/strict');
const https=require('node:https');
const crypto=require('node:crypto');
const local=process.env.ALONG_TEST_URL;
assert(local,'Run .venv/bin/python checks/browser_tests.py https');
(async()=>{
  const state=await (await fetch(local+'api/status')).json();
  const {url,fingerprint}=state.https;
  assert.match(url,/^https:/);
  const ca=new crypto.X509Certificate(Buffer.from(await (await fetch(state.phone+'Along-Root.cer')).arrayBuffer()));
  assert.equal(ca.fingerprint256,fingerprint);
  assert(ca.ca);
  // Verify the actual LAN address and trust chain separately from the UI simulation.
  await new Promise((resolve,reject)=>{
    https.get(url+'api/status',{ca:ca.toString(),rejectUnauthorized:true},res=>{
      assert(res.socket.authorized);assert.equal(res.statusCode,200);
      res.resume();res.once('end',resolve);
    }).on('error',reject);
  });
  const browser=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio','--no-proxy-server']});
  try{
    const mac=await browser.newPage({viewport:{width:1280,height:820}});
    await mac.goto(local);await mac.click('#phone');
    await mac.waitForFunction(()=>document.querySelectorAll('.phoneLink img').length===2&&[...document.querySelectorAll('.phoneLink img')].every(i=>i.naturalWidth));
    assert.equal(await mac.textContent('.certInfo code'),fingerprint);
    if(process.argv[2])await mac.screenshot({path:process.argv[2]+'/phone-trust.png'});
    // This disposable context has no device trust store. Only the test context skips its certificate dialog.
    const p=await browser.newPage({...devices['Pixel 7'],ignoreHTTPSErrors:true});
    p.setDefaultTimeout(12000);
    let choosers=0,asks=0;const errors=[];
    p.on('filechooser',()=>choosers++);p.on('pageerror',e=>errors.push(e.message));
    await p.route('**/api/ask',r=>{
      asks++;return r.fulfill({json:{say:[['Thank you.','谢谢。']],tip:null}});
    });
    await p.route('**/api/asr*',r=>r.fulfill({json:{text:'Hello.'}}));
    await p.goto(state.phone);
    await p.click('#next');await p.waitForSelector('.openVoice');
    assert.equal(await p.getAttribute('.openVoice','href'),url);
    assert.equal(choosers,0);
    if(process.argv[2])await p.screenshot({path:process.argv[2]+'/phone-http.png'});
    await p.click('.openVoice');await p.waitForURL(url);
    await p.waitForFunction(()=>typeof syncReady!=='undefined'&&syncReady&&canListen());
    await p.evaluate(()=>{
      window.opens=0;
      navigator.mediaDevices.getUserMedia=async()=>{
        opens++;
        const dest=mic.ctx.createMediaStreamDestination();
        window.inject=()=>{
          const tone=mic.ctx.createOscillator();tone.connect(dest);tone.start();tone.stop(mic.ctx.currentTime+.45);
        };
        return dest.stream;
      };
      prefs.voice='server';prefs.delay=600;
    });
    await p.click('#next');assert(!await p.isVisible('#dialog'));
    const ready=n=>p.waitForFunction(k=>mic.on&&mic.node&&!mic.blocked&&!speaker.busy&&lesson.turns[k]?.heard,n);
    await ready(0);
    for(const n of [1,2]){await p.evaluate(()=>inject());await ready(n)}
    assert.equal(await p.evaluate(()=>opens),1);
    assert.equal(choosers,0);assert.equal(asks,3);assert.deepEqual(errors,[]);
    await p.click('#next');
    console.log('PASS: LAN certificate and IP verified, QR setup, HTTP guidance, HTTPS AudioWorklet, two utterances, one mic, zero file pickers');
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
