// Run from the project root: node tests/receive-suite.cjs <clear fixture> <SuiteExport dir> <lab web root>
// Only synthetic fixtures. TI uses the local Vite build, TT its lab source tree.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {pathToFileURL}=require('node:url')
const [clear,dir,web]=process.argv.slice(2)
const pass=process.env.EPS_LAB_PASSPHRASE
const ti=fs.existsSync('src/eps-common/meeting-package.mjs')
const base=path.resolve(ti?'src/eps-common':'integration/eps-common')
const origin='https://eps-lab.invalid'
const load=f=>fs.readFileSync(f,'utf8')
const raw=load(clear), original=JSON.parse(raw), encrypted=load(path.join(dir,'tennis.json'))
const mixed=load(path.join(dir,'mixed.json'))
async function direct(){
  const m=await import(pathToFileURL(path.join(base,'meeting-package.mjs')))
  const p=await import(pathToFileURL(path.join(base,'paquet-eps-v1.mjs')))
  assert.ok(pass)
  await assert.rejects(m.readFileText(encrypted,pass),/Recette/)
  globalThis.location={origin}
  const operations=await m.readFileText(encrypted,pass)
  assert.deepEqual(operations,original.envelopes)
  assert.deepEqual(await m.readFileText(raw),operations)
  assert.deepEqual(await m.readFileText(JSON.stringify(operations)),operations)
  const initial=operations.filter(e=>e.revision===1)
  const corrected=m.planBatch(initial,operations)
  assert.deepEqual(corrected.additions,operations.filter(e=>e.revision===2))
  assert.equal(corrected.additions.length,3)
  assert.equal(m.planBatch(operations,operations).additions.length,0)
  for(const secret of ['','incorrect'])await assert.rejects(m.readFileText(encrypted,secret))
  for(const data of [mixed,load(path.join(dir,'addressed.json')),JSON.stringify(Array(1001).fill(operations[0])),
      'é'.repeat(4194305),JSON.stringify(await p.encryptExchangePackage({...original,fingerprint:'0'.repeat(64)},pass))])
    await assert.rejects(m.readFileText(data,pass))
  for(const delta of [{version:2},{algorithm:'unknown'},{kdf:'unknown'},{iterations:1},{salt:'AAAA'},{iv:'AAAA'},
      {ciphertext:'AAAA'},{createdAt:'2026-02-01T00:00:00Z'},{packageId:'changed'}])
    await assert.rejects(m.readFileText(JSON.stringify({...JSON.parse(encrypted),...delta}),pass))
  // Repackaging by the other known Tennis editor must preserve original authors.
  for(const producer of ['tournois-sport-individuel','tennis-de-table-eps']){
    const other=operations.filter(e=>e.sourceApp!==producer)
    assert.ok(other.length)
    const repacked=await m.makePackage(other,producer)
    assert.deepEqual(await m.readFileText(JSON.stringify(repacked)),other)
    assert.deepEqual(await m.readFileText(JSON.stringify(await p.encryptExchangePackage(repacked,pass)),pass),other)
  }
  const foreign=await p.createExchangePackage(operations,{app:'other',version:'1'})
  await assert.rejects(m.readFileText(JSON.stringify(foreign)))
  console.log('PASS six original operations, three corrections, replay, legacy, wrong secret, mixed, volume, metadata, integrity, origin')
}
async function run(engine){
  const root=path.resolve(web), errors=[], external=[]
  const b=await engine.launch(engine.name()==='chromium'?{channel:'chrome'}:{})
  try{
    const c=await b.newContext({offline:engine.name()==='chromium',serviceWorkers:'block'})
    await c.route('**/*',r=>{
      const u=new URL(r.request().url()),f=path.resolve(root,'.'+(u.pathname==='/'?'/index.html':u.pathname))
      if(u.origin!==origin)external.push(u.origin)
      if(u.origin!==origin||!f.startsWith(root+path.sep)||!fs.existsSync(f)||!fs.statSync(f).isFile())return r.abort()
      return r.fulfill({path:f,...(f.endsWith('.mjs')?{contentType:'application/javascript'}:{})})
    })
    const page=await c.newPage()
    page.setDefaultTimeout(16000)
    let accept=false,dialogs=0
    page.on('dialog',async d=>{
      if(d.type()!=='confirm'||!d.message().includes('6 opération(s)'))errors.push('unexpected dialog')
      dialogs++
      if(accept)await d.accept();else await d.dismiss()
    })
    page.on('pageerror',e=>errors.push(e.message))
    const box=page.locator('[data-meetings=lab]').first(),status=box.locator('[role=status]')
    const file=box.locator('input[type=file]'),password=box.locator('input[type=password]')
    async function ready(n){
      if(ti)await page.getByText('Paquet de rencontres',{exact:false}).first().click()
      await status.filter({hasText:n+' rencontre(s)'}).waitFor()
    }
    async function send(data,secret){
      await password.fill(secret)
      const [picker]=await Promise.all([page.waitForEvent('filechooser'),file.click()])
      await picker.setFiles({name:'fixture.json',mimeType:'application/json',buffer:Buffer.from(data)})
      await box.locator('input[type=file]:enabled').waitFor()
      assert.equal((await password.inputValue()).length,0)
    }
    await page.goto(origin+'/')
    await ready(0)
    await send(encrypted,'incorrect')
    assert.match(await status.textContent(),/incorrect/)
    await send(mixed,pass)
    assert.match(await status.textContent(),/incompatible/)
    assert.equal(dialogs,0)
    await send(encrypted,pass)
    assert.equal(dialogs,1)
    await page.reload();await ready(0)
    accept=true
    await send(encrypted,pass)
    await status.filter({hasText:'3 rencontre(s)'}).waitFor()
    await page.reload();await ready(3)
    await send(encrypted,pass)
    await send(raw,'')
    assert.equal(dialogs,2)
    assert.match(await status.textContent(),/Déjà reçu/)
    const checks=box.locator('input[type=checkbox]')
    assert.equal(await checks.count(),3)
    for(const [players,matches] of [[6,15],[7,21],[8,28]])
      await box.getByText(new RegExp(players+' joueurs.*'+matches+' matchs.*r2')).first().waitFor()
    for(const check of await checks.all())await check.check()
    const download=page.waitForEvent('download')
    await box.getByRole('button',{name:'Exporter la sélection en un paquet'}).click()
    assert.deepEqual(JSON.parse(load(await (await download).path())).envelopes,original.envelopes)
    assert.deepEqual(errors,[]);assert.deepEqual(external,[])
    console.log(engine.name(),ti?'TI':'TT','PASS refusals, cancel/reload, confirm, replay, 6/7/8 r2, exact re-export')
  }finally{await b.close()}
}
;(async()=>{
  if(!process.argv.includes('--ui-only'))await direct()
  if(process.argv.includes('--direct-only'))return
  const {chromium,webkit}=require('playwright')
  if(!process.argv.includes('--webkit'))await run(chromium)
  await run(webkit)
})().catch(e=>{console.error(e.message.slice(0,250),e.stack.split('\n').filter(l=>l.includes('receive-suite.cjs')).join('\n').slice(-250));process.exitCode=1})
