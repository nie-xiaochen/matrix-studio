// Run with node scripts/check-ui.mjs. No external platform connections or real accounts.
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/app.js';
import { loadConfig, ensureDataDirs } from '../src/config.js';
import { Store } from '../src/store.js';
import { PublishManager } from '../src/manager.js';

const dir = await mkdtemp(join(tmpdir(), 'matrix-ui-'));
const config = loadConfig({dataDir: dir, port: 0});
ensureDataDirs(config);
const store = new Store(config.dbPath);
const manager = new PublishManager({ store, config });
const server = createServer(createApp({store, manager, config}));
server.listen(0,'127.0.0.1');
await once(server, 'listening');
const url = 'http://127.0.0.1:' + server.address().port;
const browserErrors = [];
const overflow = [];
let browser;
try {
  browser = await chromium.launch({channel: config.browserChannel, headless: true});
  const page = await browser.newPage({viewport:{width:1440,height:920}, locale:'zh-CN'});
  page.setDefaultTimeout(5000);
  page.on('pageerror', err => {browserErrors.push(err.message); console.error(err);});
  const shot = async (name, fullPage=false) => {
    if (!process.env.MATRIX_UI_SHOTS) return;
    await page.screenshot({path:join(process.env.MATRIX_UI_SHOTS, name+'.png'), animations:'disabled', fullPage});
  };
  const screen = name => page.locator('#view[data-screen="'+name+'"] h1').waitFor();
  const click = selector => page.locator(selector).first().click();
  const go = async name => {
    await page.evaluate(name => { location.hash = '#/'+name; }, name);
    await screen(name);
  };
  const size = (width, height=880) => page.setViewportSize({width, height});
  const checkWidth = async () => {
    const problem = await page.evaluate(() => {
      if (document.documentElement.scrollWidth <= innerWidth + 1) return;
      return [location.hash, innerWidth, document.documentElement.scrollWidth,
        [...document.querySelectorAll('.view-inner *')].filter(e=>e.getBoundingClientRect().right > innerWidth+1)
          .slice(0,5).map(e=>e.className)];
    });
    if (problem) { overflow.push(problem); console.error('Overflow:',problem); }
  };
  let state;
  await page.route('**/*', route => {
    const req = route.request();
    if (req.url() === url+'/api/state' && state) return route.fulfill({json:state});
    if (!req.url().startsWith(url+'/') || req.method()!=='GET') return route.abort();
    return route.continue();
  });
  await page.goto(url);
  await screen('dashboard');
  assert.equal(await page.title(), '工作台 · 矩阵工坊');
  assert.equal(await page.locator('.brand-name').textContent(), '矩阵工坊');
  await shot('first-run');
  await size(768);
  await shot('first-tablet');
  await size(1440,920);
  await click('.mark-xiaohongshu');
  await screen('account-create');
  assert.equal(await page.inputValue('#new-account-platform'), 'xiaohongshu');
  await shot('account-create');
  await click('#add-account-submit');
  assert.equal(await page.getAttribute('#new-account-name','aria-invalid'),'true');
  await page.fill('#new-account-name','本地测试');
  await go('dashboard');
  await size(390,844);
  await shot('first-mobile');
  for(const name of ['publish','accounts','logins','tasks','metrics','guide']) {
    await go(name);
    await checkWidth();
  }
  console.log('First-run screens OK');
  state = await (await page.request.get(url+'/api/state')).json();
  const names = ['旅行日记','周末去哪里','城市慢游','镜头里的日常','风景手记'];
  state.accounts = Object.keys(state.app.platforms).map((platform,i)=>({
    id:'demo'+i, name:names[i], platform, status:'connected', note:'演示账号'
  }));
  const statuses = ['awaiting_confirm','published','scheduled','failed','published'];
  const titles = ['周末去海边，记录一整天的风','一条适合散步的城市路线','在山间等一场日落','雨后的街角咖啡馆','十二月的旅行手记'];
  state.tasks = statuses.map((status,i)=>({
    id:'task'+i, accountId:'demo'+i, status, title:titles[i], platform:state.accounts[i].platform,
    mode: i ? 'auto':'confirm', contentType:['video','image_text','video','video','article'][i],
    createdAt:new Date(Date.now()-60000*(i+1)*12).toISOString(),
    scheduledAt: i===2 ? new Date(Date.now()+3600000).toISOString() : null,
    images:[{name:'cover.jpg',size:921600}],
    videoName:'demo.mp4', videoSize: 8096000,
  }));
  Object.assign(state.stats,{accounts:5,connected:5,total:5,scheduled:1,awaitingConfirm:1,failed:1,published:2});
  const syncedAt = new Date().toISOString();
  state.metrics.posts = state.tasks.slice(0,3).map((task,i)=>({
    accountId: task.accountId, platform:task.platform, title:titles[(i+2)%5],
    contentType:task.contentType, publishedAt: task.createdAt, plays:[12080,3632,2517][i],
    likes:[528,190,106][i],comments:[62,25,11][i], favorites:[139,72,40][i], shares:[44,9,6][i]
  }));
  state.metrics.syncStates = state.metrics.posts.map(p=>({accountId:p.accountId, syncedAt,postCount:1}));
  // Relative dates keep the seven-day and thirty-day reports reproducible.
  const series = [8,16,10,20,14,25,13];
  const successes = [4,9,7,14,9,17,9];
  for (let i=6;i>=0;i--) {
    for (let j=i===6?5:0;j<series[i];j++) {
      const platform = [0,1,0,2,1,3,0,4,1,2,0,3,0][(i*3+j)%13];
      const when = new Date();
      when.setDate(when.getDate() - (6-i));
      when.setHours(i===6 ? 0 : 16,59-j,0,0);
      const published = i===6 ? j-5<successes[i]-2 : j<successes[i];
      state.tasks.push({...state.tasks[platform],id:'sample'+i+'-'+j,title:titles[(i+j)%5]+' · '+(j+1),
        createdAt:when.toISOString(),scheduledAt:null,status:published?'published':'canceled'});
    }
  }
  state.stats.total = state.tasks.length;
  state.stats.published = state.tasks.filter(t=>t.status==='published').length;
  state.stats.canceled = state.tasks.filter(t=>t.status==='canceled').length;
  await size(1440,1030);
  await page.goto(url+'/#/dashboard');
  await page.reload();
  await page.locator('.mini-task').first().waitFor();
  await page.mouse.move(0,0);
  await shot('dashboard');
  await click('[data-action="refresh-state"]');
  await page.locator('.toolbar button:disabled').waitFor({state:'hidden'});
  await page.locator('.toast').evaluateAll(items=>items.forEach(item=>item.remove()));
  assert.equal(await page.locator('.sample').count(),7);
  assert.equal(await page.innerText('.donut strong'),String(state.tasks.length));
  await click('[data-days="30"]');
  assert.equal(await page.locator('.sample').count(),30);
  await click('[data-days="7"]');
  await click('#theme');
  await page.mouse.move(0,0);
  await shot('dark');
  await page.keyboard.press('Control+k');
  await page.fill('#lookup','旅行日记');
  await page.keyboard.press('Enter');
  await screen('logins');
  assert.equal(await page.evaluate(()=>document.activeElement.dataset.accountId),'demo0');
  await go('dashboard');
  await click('#collapse');
  await page.waitForFunction(()=>document.querySelector('.sidebar').offsetWidth===76);
  await checkWidth();
  await page.keyboard.press('Control+k');
  await page.fill('#lookup','周末去海边');
  await shot('search');
  await page.keyboard.press('Enter');
  await screen('tasks');
  assert.equal(await page.evaluate(()=>document.activeElement.dataset.taskId),'task0');
  await go('dashboard');
  await click('#collapse');
  await click('#theme');
  await click('.stat-icon.red');
  await screen('tasks');
  assert.equal(await page.locator('.task-card').count(),1);
  assert.equal(await page.locator('.task-card').getAttribute('data-task-id'),'task3');
  await click('[data-filter="all"]');
  await page.selectOption('#task-platform-filter','douyin');
  await click('[data-filter="failed"]');
  await click('[data-action="reset-filters"]');
  assert.equal(await page.locator('.task-card').count(),state.tasks.length);
  await go('dashboard');
  await click('.mini-task');
  await screen('tasks');
  assert.equal(await page.evaluate(()=>document.activeElement.dataset.taskId),'task0');
  await click('.density');
  await click('.density');
  await shot('tasks');
  await go('accounts');
  await shot('accounts');
  await go('logins');
  await shot('accounts-multi-platform');
  await go('publish');
  await shot('publish-upload-types');
  await click('#publish-submit');
  assert.equal(await page.getAttribute('#title-input','aria-invalid'),'true');
  await page.fill('#title-input','视频草稿');
  await page.fill('#tags-input','x'.repeat(25));
  await click('#publish-submit');
  assert.equal(await page.getAttribute('#tags-input','aria-invalid'),'true');
  await page.fill('#tags-input','');
  await click('#publish-submit');
  assert.equal(await page.getAttribute('#dropzone','aria-invalid'),'true');
  await page.evaluate(()=>scrollTo(0,0));
  await click('.account-choice:has([value="demo1"])');
  await page.fill('#title-input','视频草稿');
  await page.fill('#desc-input','第一行\n第二行');
  await page.setInputFiles('#video-input',{name:'example.mp4',mimeType:'video/mp4',buffer:Buffer.from('placeholder')});
  await page.evaluate(()=>scrollTo(0,0));
  await shot('publish-multi-platform');
  await click('.content-type-option:has([value="image_text"])');
  assert.equal(await page.inputValue('#title-input'),'');
  await page.fill('#title-input','图文草稿');
  await page.setInputFiles('#image-input',{name:'demo.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')});
  await page.evaluate(()=>scrollTo(0,0));
  await shot('xhs-image-text');
  await click('.content-type-option:has([value="article"])');
  await shot('wechat-official-article');
  await click('.content-type-option:has([value="image_text"])');
  assert.equal(await page.inputValue('#title-input'),'图文草稿');
  assert.equal(await page.locator('.image-previews img').count(),1);
  await click('.content-type-option:has([value="video"])');
  assert.equal(await page.inputValue('#title-input'),'视频草稿');
  assert.equal(await page.inputValue('#desc-input'),'第一行\n第二行');
  assert.match(await page.innerText('#dropzone'), /example.mp4/);
  await click('.mode-option:has([value="confirm"])');
  await click('.mode-option:has([value="later"])');
  assert.ok(await page.inputValue('#schedule-input'));
  await page.focus('#title-input');
  state.stats.active=1;
  state.accounts[0].note = '轮询更新';
  await page.waitForFunction(()=>document.querySelector('#nav-task-count').textContent==='3');
  assert.equal(await page.evaluate(()=>document.activeElement.id),'title-input');
  await page.locator('#title-input').blur();
  await page.getByText('轮询更新').waitFor();
  await page.evaluate(()=>scrollTo(0,420));
  await page.locator('.editor-index a').click();
  await screen('preview');
  const player = await page.locator('.phone-video').elementHandle();
  state.accounts[1].note='预览更新';
  state.stats.active=2;
  await page.waitForFunction(()=>document.querySelector('#nav-task-count').textContent==='4');
  assert.ok(await player.evaluate(e=>e.isConnected));
  await click('.page-actions a');
  await screen('publish');
  assert.equal(await page.evaluate(()=>scrollY),420);
  assert.equal(await page.locator('[name="publishAccounts"]:checked').count(),2);
  await click('[data-action="clear-file"]');
  await go('preview');
  await shot('publish-preview');
  console.log('Filters, drafts, media identity, scroll and polling OK');
  state.stats.active=0;
  state.accounts.forEach(a=>a.note='演示账号');
  await go('metrics');
  await page.reload();
  await screen('metrics');
  assert.equal(await page.locator('.metrics-post').count(),3);
  await page.selectOption('#metrics-filter','douyin');
  assert.equal(await page.locator('.metrics-post').count(),1);
  await page.selectOption('#metrics-filter','all');
  await page.emulateMedia({reducedMotion:'reduce'});
  for (const width of [1440,1100,960,768,390,320]) {
    await size(width,width===390?844:900);
    for (const name of ['dashboard','accounts','account-create','logins','publish','preview','tasks','metrics','guide']) {
      await go(name);
      await checkWidth();
      if(width===1440 && ['metrics','guide'].includes(name)) await shot(name==='metrics'?'post-metrics':name);
      if(width===390 && ['dashboard','publish','tasks','metrics'].includes(name)) await shot(name+'-mobile');
      if(width===960 && name==='dashboard') await shot('small');
    }
  }
  assert.equal(await page.evaluate(()=>document.querySelector('.view-inner').getAnimations().length),0);
  await size(1280,940);
  await click('#theme');
  for (const name of ['metrics','publish','tasks','accounts','logins','guide','preview']) {
    await go(name);
    await checkWidth();
    await shot(name+'-dark');
  }
  await size(320);
  await go('dashboard');
  await click('[data-route-link="publish"]');
  await screen('publish');
  await page.locator('.content-type-option').nth(1).click();
  assert.equal(await page.locator('#image-input').count(),1);
  await page.locator('.content-type-option').nth(2).click();
  await page.locator('.content-type-option').nth(2).press('ArrowLeft');
  assert.equal(await page.locator('#image-input[multiple]').count(),1);
  assert.deepEqual(browserErrors,[]);
  assert.deepEqual(overflow,[]);
  console.log('9 routes at 6 viewport sizes and reduced motion OK');
} finally {
  await browser?.close();
  manager.shutdownAll();
  server.close();
  store.close();
  await rm(dir,{recursive:true,force:true});
}
