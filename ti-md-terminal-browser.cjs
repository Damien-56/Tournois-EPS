const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{pathToFileURL}=require('node:url');
const {chromium,webkit}=require(process.env.EPS_TEST_PLAYWRIGHT);
const root=path.resolve('dist'),origin='https://ti-tournament-recette.invalid',key='tournois-eps.local.v1';
(async()=>{
 const {tables,appendMeeting,markMeeting}=await import(pathToFileURL(path.resolve('src/integration/meeting-file.js')));
 for(const [browserType,kind,options] of [[chromium,'Chrome',{channel:'chrome',args:['--disable-background-networking']}],[webkit,'WebKit',{}]]){
 const browser=await browserType.launch(options);
 try{const ctx=await browser.newContext({serviceWorkers:'block'});try{
 await ctx.route('**/*',r=>{const u=new URL(r.request().url()),f=path.resolve(root,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(u.origin!==origin||!f.startsWith(root+path.sep)||!fs.existsSync(f))return r.abort();return r.fulfill({path:f,...(/\.m?js$/.test(f)?{contentType:'text/javascript'}:{})})});
 const p=await ctx.newPage(),errors=[];p.setDefaultTimeout(12000);
 p.on('dialog',d=>d.type()==='confirm'?d.accept():d.dismiss());
 p.on('pageerror',e=>errors.push(e.message));
 const button=(name)=>p.getByRole('button',{name,exact:typeof name==='string'}).first();
 const read=()=>p.evaluate(k=>JSON.parse(localStorage.getItem(k)),key);
 const n=6, rows=Array.from({length:n},(_,i)=>({studentId:'joueur-'+i,start:1+Math.floor(i/2),end:[2,3,1,1,2,3][i],position:[1,0,2,1,2,1][i]}));
 const log=appendMeeting([],tables('rencontre-lab-1',rows),'tennis-de-table-eps');
 await p.goto(origin+'/');await button(/Ouvrir les r.glages/).click();
 await p.getByPlaceholder(/Nom de la classe/).fill('LAB MD');
 await button(/\+ Cr.er/).click();await p.getByPlaceholder(/Collez une liste/).fill(Array.from({length:n},(_,i)=>'Eleve LAB '+i).join('\n'));await button('Ajouter').click();
 const reg=p.getByRole('region',{name:/change de bilan/});
 const upload=async(data)=>reg.getByLabel('Recevoir le bilan').setInputFiles({name:'lab.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});
 await upload(log);await button('Confirmer le bilan').click();await reg.getByText(/En attente/).waitFor();
 const choices=reg.locator('select');for(let i=0;i<n;i++)await choices.nth(i).selectOption({index:i+1});
 await button('Confirmer le bilan').click();await reg.getByText(/Bilan enregistr/).waitFor();
 const before=await read();assert.equal(before.classes[0].manualTables.log.length,1);assert.deepEqual(before.classes[0].manualTables.log,log);
 const grab=async()=>{const [d]=await Promise.all([p.waitForEvent('download'),button('Exporter le bilan').click()]);return JSON.parse(fs.readFileSync(await d.path(),'utf8'))};
 assert.deepEqual(await grab(),log);
 await reg.locator('label').filter({hasText:'Position facultative'}).nth(1).locator('input').fill('2');
 await button('Enregistrer les tables').click();await reg.getByText(/Tables enregistr/).waitFor();
 const after=await read(),updated=await grab();assert.equal(updated.length,2);assert.deepEqual(updated[0],log[0]);assert.deepEqual(after.classes[0].manualTables.log,updated);
 await p.reload();await p.locator('.class-card').first().click();await reg.waitFor();
 await upload(log);await reg.getByText(/D.j. re.u/).waitFor();assert.deepEqual(await read(),after);
 await upload(updated);await reg.getByText(/D.j. re.u/).waitFor();assert.deepEqual(await read(),after);
 const close=markMeeting(updated,'closed','tennis-de-table-eps');
 await upload(close);await button('Confirmer le bilan').click();await reg.getByText(/État terminal enregistré/).waitFor();
 const closed=await read();assert.deepEqual(closed.classes[0].students,after.classes[0].students);assert.deepEqual(closed.classes[0].manualTables.links,after.classes[0].manualTables.links);assert.deepEqual(closed.classes[0].manualTables.log,close);
 assert.equal(await reg.locator('input[type=number]:enabled').count(),0);
 await button('Retirer la rencontre du partage').click();await reg.getByText(/État enregistré/).waitFor();
 const withdrawn=await grab();assert.equal(withdrawn.at(-1).payload.status,'deleted');
 const terminal=await read();assert.deepEqual(terminal.classes[0].manualTables.log,withdrawn);assert.deepEqual(terminal.classes[0].students,after.classes[0].students);
 await upload(updated);await reg.getByText(/D.j. re.u/).waitFor();assert.deepEqual(await read(),terminal);
 await p.reload();await p.locator('.class-card').first().click();await reg.waitFor();assert.deepEqual(await read(),terminal);
 assert.deepEqual(errors,[]);
 console.log('PASS',kind,'MD 6 players, explicit mapping, receipt persisted, table corrected and exported, closure, withdrawal, links and pupils preserved, replay after reopening');
 }finally{await ctx.close()}}finally{await browser.close()}}
})().catch(e=>{console.error(e.stack);process.exitCode=1});
