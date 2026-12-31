const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{pathToFileURL}=require('node:url');
const {chromium}=require(process.env.EPS_TEST_PLAYWRIGHT);
const root=path.resolve('dist'),origin='https://ti-recette.invalid',key='tournois-eps.local.v1';
(async()=>{const browser=await chromium.launch({channel:'chrome',args:['--disable-background-networking']});try{
const context=await browser.newContext({serviceWorkers:'block'});await context.route('**/*',r=>{const u=new URL(r.request().url()),f=path.resolve(root,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(u.origin!==origin||!f.startsWith(root+path.sep)||!fs.existsSync(f))return r.abort();return r.fulfill({path:f,...(/\.m?js$/.test(f)?{contentType:'text/javascript'}:{})})});
const page=await context.newPage();page.setDefaultTimeout(15000);let accept=true;page.on('dialog',d=>d.type()==='confirm'?(accept?d.accept():d.dismiss()):d.dismiss());
const panel=p=>p.locator('section[aria-label="Effectifs ciblés PP"]'),status=p=>panel(p).locator('[role=status]'),read=p=>p.evaluate(k=>localStorage.getItem(k),key);
await page.goto(origin+'/');await panel(page).waitFor();
const {createScopedRoster}=await import(pathToFileURL(path.resolve('../pp/src/services/scopedRosterEnvelope.mjs')));
const {createExchangePackage,encryptExchangePackage}=await import(pathToFileURL(path.resolve('src/eps-common/paquet-eps-v1.mjs')));
const data={classes:[{id:'P5B',name:'5B LAB',schoolYear:'2026-2027'},{id:'P5D',name:'5D LAB',schoolYear:'2026-2027'}],students:['A','B','C','D','E'].map((id,i)=>({id,classId:i<3?'P5B':'P5D',firstName:i===0||i===3?'Homonyme':'Lab',lastName:i===0||i===3?'Double':id,active:true}))};
const make=(d,previous)=>createScopedRoster(d,{schoolYear:'2026-2027',classIds:['P5B','P5D'],destination:'tournois-sport-individuel',previous,createdAt:'2026-12-30T00:00:00Z'});
const e1=make(data),pack=async e=>encryptExchangePackage(await createExchangePackage([e],e.source),'lab-only');
async function upload(p,e,pass='lab-only'){const box=panel(p);await box.locator('input[type=password]').fill(pass);await box.locator('input[type=file]').setInputFiles({name:'lab.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(await pack(e)))});await p.waitForFunction(()=>!document.querySelector('section[aria-label="Effectifs ciblés PP"] fieldset').disabled);await status(p).waitFor()}
const initial=await read(page);accept=false;await upload(page,e1);assert.equal(await read(page),initial);await upload(page,e1,'wrong');assert.equal(await read(page),initial);
accept=true;await upload(page,e1);const one=JSON.parse(await read(page));assert.equal(one.classes.length,2);assert.equal(one.classes.reduce((n,c)=>n+c.students.length,0),5);
await upload(page,e1);assert.deepEqual(JSON.parse(await read(page)),one);
// Create a historical result fixture directly in this isolated origin, never in the teacher's app.
const date='2026-12-30T10:00:00.000Z';const A=one.classes.find(c=>c.externalId==='P5B'),sA=A.students.find(s=>s.externalId==='A'),sB=A.students.find(s=>s.externalId==='B');
sA.points=42;sA.matches=2;
one.tournaments.push({id:'LAB-T',classId:A.id,name:'Historique LAB',createdAt:date,sport:'badminton',mode:'classic',matchFormat:'normal',pointsWin:3,pointsLoss:1,maxRankDiff:5,courtCount:1,groupSize:4,matches:[{id:'LAB-M',tournamentId:'LAB-T',playerAId:sA.id,playerBId:sB.id,scoreA:11,scoreB:5,playedAt:date}]});
await page.evaluate(({k,v})=>localStorage.setItem(k,JSON.stringify(v)),{k:key,v:one});await page.reload();await panel(page).waitFor();
const q=await context.newPage();q.setDefaultTimeout(15000);q.on('dialog',d=>d.type()==='confirm'?d.accept():d.dismiss());await q.goto(origin+'/');await panel(q).waitFor();
const e2=make({...data,students:data.students.map(s=>s.id==='A'?{...s,classId:'P5D'}:s)},e1);await upload(page,e2);
const after=JSON.parse(await read(page)),old=after.classes.find(c=>c.externalId==='P5B').students.find(s=>s.externalId==='A'),moved=after.classes.find(c=>c.externalId==='P5D').students.find(s=>s.externalId==='A');
assert.equal(old.active,false);assert.equal(old.points,42);assert.equal(old.matches,2);assert.equal(moved.active,true);assert.equal(moved.points,0);assert.equal(moved.id,old.id);assert.deepEqual(after.tournaments,one.tournaments);
await upload(page,e1);assert.deepEqual(JSON.parse(await read(page)),after);
await upload(q,e2);assert.deepEqual(JSON.parse(await read(page)),after);assert.match(await status(q).textContent(),/modifi|confirm/i);
await page.reload();await panel(page).waitFor();await upload(page,e2);assert.deepEqual(JSON.parse(await read(page)),after);
console.log('PASS TI vraie UI Chrome : annulation et mauvais mot de passe, 5 élèves, homonymes, transfert conserve 42 points et match en ancienne classe, nouvelle classe 0, ancien paquet et autre onglet refusés, rejeu après reload.');
}finally{await browser.close()}})().catch(e=>{console.error(e.stack);process.exitCode=1});
