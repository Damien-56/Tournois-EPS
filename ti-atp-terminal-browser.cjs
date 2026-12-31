const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{pathToFileURL}=require('node:url');
const {chromium,webkit}=require(process.env.EPS_TEST_PLAYWRIGHT);
const root=path.resolve('dist'),origin='https://ti-tournament-recette.invalid',key='tournois-eps.local.v1';
(async()=>{
 const {appendMeeting,markMeeting}=await import(pathToFileURL(path.resolve('src/integration/meeting-file.js')));
 for(const [browserType,kind,options] of [[chromium,'Chrome',{channel:'chrome',args:['--disable-background-networking']}],[webkit,'WebKit',{}]]){
 const browser=await browserType.launch(options);
 try{const ctx=await browser.newContext({serviceWorkers:'block'});try{
 await ctx.route('**/*',r=>{const u=new URL(r.request().url()),f=path.resolve(root,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(u.origin!==origin||!f.startsWith(root+path.sep)||!fs.existsSync(f))return r.abort();return r.fulfill({path:f,...(/\.m?js$/.test(f)?{contentType:'text/javascript'}:{})})});
 const p=await ctx.newPage(),errors=[];p.setDefaultTimeout(12000);
 p.on('dialog',d=>d.type()==='confirm'?d.accept():d.dismiss());
 p.on('pageerror',e=>errors.push(e.message));
 const button=(name)=>p.getByRole('button',{name,exact:typeof name==='string'}).first();
 const read=()=>p.evaluate(k=>JSON.parse(localStorage.getItem(k)),key);
 const n=7,names=Array.from({length:n},(_,i)=>'Eleve LAB '+(i+1));
 await p.goto(origin+'/');await button(/Ouvrir les r.glages/).click();
 await p.getByPlaceholder(/Nom de la classe/).fill('LAB ATP');
 await button(/\+ Cr.er/).click();await p.getByPlaceholder(/Collez une liste/).fill(names.join('\n'));await button('Ajouter').click();
 await button(/Voir les s.ances/).click();
 await p.locator('select').filter({has:p.locator('option',{hasText:'Tennis de table'})}).first().selectOption({label:'Tennis de table'});
 await p.getByRole('button',{name:/^ATP/}).click();await button(/Cr.er le tournoi/).click();
 for(const [a,b,r] of [[1,2,3],[3,4,5],[5,6,7],[7,6,1]]) {
 const sel=p.locator('.match-form select'),scores=p.locator('.match-form input[type=number]');
 for(const [i,j] of [a,b,r].entries())await sel.nth(i).selectOption({label:names[j-1]});
 await scores.first().fill('11');await scores.nth(1).fill('6');await button('Valider le match').click();
 await p.waitForTimeout(200);
 }
 assert.equal((await read()).tournaments[0].matches.length,4);
 const reg=p.getByRole('region',{name:/change de bilan/});
 const grab=async()=>{const [d]=await Promise.all([p.waitForEvent('download'),button('Exporter le bilan').click()]);return JSON.parse(fs.readFileSync(await d.path(),'utf8'))};
 const first=await grab();assert.equal(first.length,1);const before=await read();assert.deepEqual(before.tournaments[0].manualATP,first);
 const candidate=structuredClone(first[0].payload);const m=Object.values(candidate.matches)[0];m.score[1]=9;
 const updated=appendMeeting(first,candidate,'tennis-de-table-eps');assert.equal(updated.length,2);
 const upload=async(data)=>reg.getByLabel('Recevoir le bilan').setInputFiles({name:'lab.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});
 await upload(updated);await button('Confirmer le bilan').click();await reg.getByText(/Bilan enregistr/).waitFor();
 const after=await read();assert.equal(after.tournaments[0].matches.length,4);assert.deepEqual(after.tournaments[0].manualATP,updated);
 assert.equal(after.tournaments[0].matches.filter(m=>m.scoreB===9).length,1);assert.deepEqual(await grab(),updated);
 await upload(first);await reg.getByText(/D.j. re.u/).waitFor();assert.deepEqual(await read(),after);
 await button('Clôturer la rencontre').click();await reg.getByText(/État enregistré/).waitFor();
 const closed=await read(),closedLog=closed.tournaments[0].manualATP;
 assert.equal(closedLog.at(-1).payload.status,'closed');assert.deepEqual(closed.tournaments[0].matches,after.tournaments[0].matches);
 assert.deepEqual(await grab(),closedLog);
 const withdrawn=markMeeting(closedLog,'deleted','tennis-de-table-eps');
 await upload(withdrawn);await button('Confirmer le bilan').click();await reg.getByText(/État terminal enregistré/).waitFor();
 const terminal=await read();assert.deepEqual(terminal.tournaments[0].matches,after.tournaments[0].matches);assert.deepEqual(terminal.tournaments[0].manualATP,withdrawn);
 assert.equal(await p.getByRole('button',{name:'Modifier',exact:true}).count(),0);
 await upload(updated);await reg.getByText(/D.j. re.u/).waitFor();assert.deepEqual(await read(),terminal);
 await p.reload();await p.locator('.class-card').first().waitFor();
 const saved=await read();assert.deepEqual(saved,terminal);
 assert.deepEqual(errors,[]);
 console.log('PASS',kind,'ATP 7 players 4 challenges, export durable, remote correction, closure and withdrawal, exact native data, replay and reopening');
 }finally{await ctx.close()}}finally{await browser.close()}}
})().catch(e=>{console.error(e.stack);process.exitCode=1});
