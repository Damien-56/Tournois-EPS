const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium,webkit}=require(process.env.EPS_TEST_PLAYWRIGHT);
const root=path.resolve('dist'),origin='https://ti-tournament-recette.invalid',key='tournois-eps.local.v1',date='2026-12-30T08:00:00.000Z';
(async()=>{
 for(const [browserType,kind,options] of [[chromium,'Chrome',{channel:'chrome',args:['--disable-background-networking']}],[webkit,'WebKit',{}]]){
 const browser=await browserType.launch(options);
 try{const ctx=await browser.newContext({serviceWorkers:'block'});try{
 await ctx.route('**/*',r=>{const u=new URL(r.request().url()),f=path.resolve(root,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(u.origin!==origin||!f.startsWith(root+path.sep)||!fs.existsSync(f))return r.abort();return r.fulfill({path:f,...(/\.m?js$/.test(f)?{contentType:'text/javascript'}:{})})});
 const p=await ctx.newPage(),errors=[];p.setDefaultTimeout(12000);
 p.on('dialog',d=>d.type()==='confirm'?d.accept():d.dismiss());p.on('pageerror',e=>errors.push(e.message));
 const button=(name)=>p.getByRole('button',{name,exact:typeof name==='string'}).first();
 const read=()=>p.evaluate(k=>JSON.parse(localStorage.getItem(k)),key);
 const students=['a','b','c','d'].map((id,i)=>({id:'student-'+id,name:'LAB '+id,level:3,status:i===0?'absent':'present',points:0,matches:0,wins:0,losses:0,refereed:0,notes:'Témoin '+id}));
 const base={classId:'class-lab',createdAt:date,sport:'badminton',mode:'classic',matchFormat:'normal',pointsWin:3,pointsLoss:1,maxRankDiff:3,courtCount:1,groupSize:4,matches:[]};
 const t1={...base,id:'lab-old',name:'Séance LAB ancienne',sessionAttendance:students.slice(0,3).map((s,i)=>({studentId:s.id,status:i===2?'absent':'present',changedAt:date}))};
 const t2={...base,id:'lab-new',name:'Séance LAB suivante',sessionAttendance:students.map(s=>({studentId:s.id,status:s.status,changedAt:date}))};
 await p.goto(origin+'/');await p.evaluate(({k,v})=>localStorage.setItem(k,JSON.stringify(v)),{k:key,v:{version:1,classes:[{id:'class-lab',name:'LAB',createdAt:date,students}],tournaments:[t1,t2]}});
 await p.reload();await p.locator('.class-card').first().click();await p.getByRole('button',{name:/Séance LAB ancienne/}).click();
 const opts=()=>p.locator('.match-form select').first().locator('option').allTextContents();
 assert.deepEqual(await opts(),['Joueur A','LAB a','LAB b']);
 const selects=p.locator('.match-form select'),scores=p.locator('.match-form input[type=number]');
 await selects.nth(0).selectOption('student-a');await selects.nth(1).selectOption('student-b');await scores.nth(0).fill('11');await scores.nth(1).fill('8');await button('Valider le match').click();
 await p.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).tournaments[0].matches.length===1,key);
 await p.locator('details[aria-label="Appel de cette séance"] summary').click();await p.getByLabel('Présence séance LAB c').selectOption('present');
 await p.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).tournaments[0].sessionAttendance[2].status==='present',key);
 assert.deepEqual(await opts(),['Joueur A','LAB a','LAB b','LAB c']);
 const after=await read();assert.equal(after.classes[0].students[0].status,'absent');assert.equal(after.tournaments[0].matches[0].playerAId,'student-a');assert.deepEqual(after.tournaments[1],t2);assert.equal(after.classes[0].students[0].notes,'Témoin a');
 await button('← LAB').click();await p.getByRole('button',{name:/Séance LAB suivante/}).click();assert.deepEqual(await opts(),['Joueur A','LAB b','LAB c','LAB d']);assert.deepEqual(errors,[]);
 console.log('PASS',kind,'appels séparés, ancienne séance 2 puis 3 élèves; suivante distincte; résultat, présence quotidienne et notes conservés');
 }finally{await ctx.close()}}finally{await browser.close()}}
})().catch(e=>{console.error(e.stack);process.exitCode=1});