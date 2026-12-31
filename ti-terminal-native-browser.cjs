const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{pathToFileURL}=require('node:url');
const {chromium,webkit}=require(process.env.EPS_TEST_PLAYWRIGHT);
const root=path.resolve('dist'),origin='https://ti-tournament-recette.invalid',key='tournois-eps.local.v1';
(async()=>{
 const {fromDraft,markPool}=await import(pathToFileURL(path.resolve('src/integration/pool-file.js')));
 for(const [browserType,kind,options] of [[chromium,'Chrome',{channel:'chrome',args:['--disable-background-networking']}],[webkit,'WebKit',{}]]){
 console.log("START",kind); const browser=await browserType.launch(options);
 try{for(const n of [21]){
 const ctx=await browser.newContext({serviceWorkers:'block'});try{
 await ctx.route('**/*',r=>{const u=new URL(r.request().url()),f=path.resolve(root,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(u.origin!==origin||!f.startsWith(root+path.sep)||!fs.existsSync(f))return r.abort();return r.fulfill({path:f,...(/\.m?js$/.test(f)?{contentType:'text/javascript'}:{})})});
 const p=await ctx.newPage(),errors=[];p.setDefaultTimeout(12000);
 p.on('dialog',d=>d.type()==='confirm'?d.accept():d.dismiss());
 p.on('pageerror',e=>errors.push(e.message));
 const button=(name)=>p.getByRole('button',{name,exact:typeof name==='string'}).first();
 const read=()=>p.evaluate(k=>JSON.parse(localStorage.getItem(k)),key);
 const id=()=>crypto.randomUUID();
 const rows=[6,7,8].flatMap((size,i)=>Array.from({length:size},()=>({studentId:id(),status:'valid',pool:i+1})));
 const games=rows.flatMap((a,i)=>rows.slice(i+1).filter(b=>b.pool===a.pool).map(b=>({id:id(),a:a.studentId,b:b.studentId,x:11,y:4})));
 const log=fromDraft({id:id(),mode:'Poules',rows,games});
 const matchCount=64;
 assert.equal(Object.keys(log[0].payload.matches).length,matchCount);
 console.log("fixture",matchCount); await p.goto(origin+'/');await button(/Ouvrir les r.glages/).click();
 await p.getByPlaceholder(/Nom de la classe/).fill('LAB '+n);
 await button(/\+ Cr.er/).click();await p.getByPlaceholder(/Collez une liste/).fill(Array.from({length:n+2},(_,i)=>'Eleve LAB '+i).join('\n'));await button('Ajouter').click();
 const reg=p.getByRole('region',{name:'Poule par fichier'});
 const upload=async(data)=>reg.getByLabel('Importer une poule Tennis').setInputFiles({name:'lab.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});
 await upload(log); await button('Confirmer la poule').click();await reg.getByText(/En attente/).waitFor();
 const choices=reg.locator('select');for(let i=0;i<n;i++){await choices.nth(i).selectOption({index:i+1});}
 await button('Confirmer la poule').click();await button('Modifier').waitFor();
 const before=await read();assert.equal(before.tournaments.length,1);assert.equal(before.tournaments[0].matches.length,matchCount);
 assert.equal(before.tournaments[0].poolFile.log.length,1);assert.equal(before.classes[0].students.length,23);assert.deepEqual(await p.locator('.group-card').evaluateAll(cards=>cards.map(x=>x.querySelectorAll('span').length)),[6,7,8]);assert.equal(before.classes[0].students.filter(x=>x.matches===0).length,2);assert.equal(await p.locator(".group-card span").filter({hasText:/rang séance/}).count(),21);
 await button('Modifier').click();await p.locator('.match-form input[type=number]').first().fill('12');await button('Enregistrer la correction').click();
 await p.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).tournaments[0].matches.some(m=>m.scoreA===12),key);
 const exportBtn=button(/Exporter la poule corrig.e/);
 const grab=async()=>{const [d]=await Promise.all([p.waitForEvent('download'),exportBtn.click()]);return JSON.parse(fs.readFileSync(await d.path(),'utf8'))};
 const updated=await grab();assert.equal(updated.length,2);assert.deepEqual(updated[0],log[0]);assert.equal(Object.values(updated[1].payload.matches).filter(m=>m.score[0]===12).length,1);
 const persisted=await read();assert.deepEqual(persisted.tournaments[0].poolFile.log,updated);
 assert.deepEqual(await grab(),updated);
 await p.reload();await p.locator('.class-card').first().click();await reg.waitFor();
 await upload(log);await reg.getByText(/D.j. re.u/).waitFor();assert.deepEqual(await read(),persisted);
 await upload(updated);await reg.getByText(/D.j. re.u/).waitFor();assert.deepEqual(await read(),persisted);
 await p.locator('.tournament-row').first().click();await button('Cloturer le partage').click();
 await p.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).tournaments[0].poolFile.log.at(-1).payload.status==='closed',key)
 const closed=await read();const strip=x=>{const y=structuredClone(x);delete y.tournaments[0].poolFile;return y};assert.deepEqual(strip(closed),strip(persisted));assert.equal(await p.getByRole('button',{name:'Modifier',exact:true}).count(),0)
 const closeFile=await grab();assert.deepEqual(closeFile,closed.tournaments[0].poolFile.log)
 const withdraw=markPool(closeFile,'deleted','tennis-de-table-eps')
 await p.reload();await p.locator('.class-card').first().click();await reg.waitFor();await upload(withdraw);await button('Confirmer la poule').click()
 await p.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).tournaments[0].poolFile.log.at(-1).payload.status==='deleted',key)
 const withdrawn=await read();assert.deepEqual(strip(withdrawn),strip(persisted));assert.equal(await p.getByRole('button',{name:'Modifier',exact:true}).count(),0)
 await p.reload();await p.locator('.class-card').first().click();await reg.waitFor();await upload(closeFile);await reg.getByText(/D.j. re.u/).waitFor();assert.deepEqual(await read(),withdrawn)
 console.log('PASS',kind,'TI explicit close, export, remote withdrawal, no sports or class data change, no re-opening')

 assert.deepEqual(errors,[]);
 console.log('PASS',kind,n,'players',matchCount,'matches, explicit mapping, correction saved before download, re-export and replay after reopening');
 }finally{await ctx.close()}}
 }finally{await browser.close()}}
})().catch(e=>{console.log("ERROR",String(e),e?.stack);process.exitCode=1});
