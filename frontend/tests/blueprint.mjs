// Run against a local Next build with the API available. No account needed.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {matchSkills, diagnostics} from '../src/services/review.mjs';

const origin=process.env.TEST_ORIGIN||'http://127.0.0.1:3000';
const sample=await readFile(new URL('../public/sample-resume.txt',import.meta.url),'utf8');
const jd='5+ years building PostgreSQL Redis Kafka gRPC';
assert.deepEqual(matchSkills(sample,jd).missing,['Kafka','gRPC']);
const browser=await chromium.launch();
const page=await browser.newPage({viewport:{width:1360,height:920}});
const errors=[],posts=[];
page.on('pageerror',e=>errors.push(e.message));
page.on('request',r=>{if(r.method()==='POST')posts.push(r.url())});
page.setDefaultTimeout(30000);
const button=name=>page.getByRole('button',{name,exact:typeof name==='string'}).first();
const click=name=>button(name).click();
const check=async name=>{
  if(process.env.SCREENSHOTS) await page.screenshot({path:'../.audit/'+name+'.png'});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,name);
};
const download=async name=>{
  const [file]=await Promise.all([page.waitForEvent('download'),click(name)]);
  if(process.env.SCREENSHOTS)await file.saveAs('../.audit/'+file.suggestedFilename());
  return readFile(await file.path());
};
try {
  await page.goto(origin);
  await button('Sign in').waitFor({timeout:60000});
  await click(/Tailor to a job/);
  await page.locator('#jd-input').fill(jd);
  await click('Use sample resume');
  await button('Review Kafka').waitFor();
  await click('Review Kafka');
  await page.locator('[data-workflow=roast]').click();
  await click('Continue to selected workflow');
  await click('ATS Parse');
  assert.ok((await page.getByText(/Nexa Solutions/).count())>0);
  assert.ok((await page.getByText(/alex.morgan@email/).count())>0);
  assert.equal(await page.locator('[data-severity]').first().getAttribute('data-severity'),'high');
  await check('roast');
  await click('Human vs. ATS');
  assert.equal(await page.locator('pre').last().textContent(),sample);
  await click('Close comparison');
  await click(/Fix in Improve/);
  await button('Accept all').waitFor();
  await click('Accept all');
  await click('Undo');
  await page.getByText(/0 \/ 3 reviewed/).waitFor();
  await click('Accept all');
  await page.reload();
  await page.getByText(/3 \/ 3 reviewed/).waitFor();
  await check('improve');
  for(const type of ['TXT','DOCX','PDF']){
    await page.locator('summary').click();
    const bytes=await download('Download '+type);
    if(type==='TXT'){
      assert.match(bytes.toString(),/Led daily standups/);
      assert.ok(diagnostics(bytes.toString()).overall>diagnostics(sample).overall);
    }else if(type==='DOCX') assert.equal(bytes.subarray(0,2).toString(),'PK');
    else {
      assert.equal(bytes.subarray(0,4).toString(),'%PDF');
      await browser.newPage().then(async local=>{
        local.setDefaultTimeout(30000);
        local.on('pageerror',e=>errors.push(e.message));
        local.on('request',r=>{if(r.method()==='POST')posts.push(r.url())});
        await local.goto(origin);
        await local.getByRole('button',{name:'Sign in',exact:true}).waitFor({timeout:60000});
        await local.locator('input[type=file]').setInputFiles({name:'personal.pdf',mimeType:'application/pdf',buffer:bytes});
        await local.getByText(/Private PDF/).waitFor();
        await local.getByRole('button',{name:'Continue to selected workflow'}).click();
        await local.getByText('ATS Parse').click();
        await local.getByText(/Led daily standups/).first().waitFor();
        await local.close();
      });
    }
  }
  await page.keyboard.press('Control+k');
  await page.getByRole('searchbox').fill('interview');
  await page.keyboard.press('Enter');
  const answer=page.locator('#answer-input');
  await answer.fill('In 2023 at CloudScale I built a tool.');
  await click('Eng Manager');
  await click('Keep practicing');
  await page.reload();
  await answer.waitFor();
  assert.match(await answer.inputValue(),/CloudScale/);
  await page.setViewportSize({width:375,height:812});
  await page.getByText(/^01:\d\d$/).waitFor();
  await check('mobile-interview');
  for(let i=0;i<3;i++){
    if(i) await answer.fill('When we needed to fix latency, I built a cache. I reduced latency by 30%.');
    await click('Submit answer');
    await click(i===2?'View scorecard':'Next question');
  }
  await check('scorecard');
  assert.equal((await download('Download scorecard PNG')).subarray(1,4).toString(),'PNG');
  assert.deepEqual(posts,[]);
  assert.deepEqual(errors,[]);
  console.log('Demo, reload, mobile interview, scorecard, exports and private PDF passed.');
} catch(error){
  console.error(errors,posts,await page.locator('body').innerText().then(s=>s.slice(0,1100)));
  throw error;
} finally {await browser.close()}
