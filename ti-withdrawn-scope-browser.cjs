const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{pathToFileURL}=require('node:url');const {chromium,webkit}=require(process.env.EPS_TEST_PLAYWRIGHT);
const root=path.resolve('dist'),origin='https://eps-lab.invalid',app='tournois-sport-individuel',outbox=app+':manual-v2',storeKey='tournois-eps.local.v1',relayPath=process.env.EPS_RELAY_LAB;
const date='2026-12-30T00:00:00.000Z';
const held=e=>e.payload.eventId==='LAB-TT'||e.payload.sessionId==='LAB-TT';
(async()=>{
 const {atp,appendMeeting}=await import(pathToFileURL(path.resolve('src/integration/meeting-file.js')));
 const {validateEnvelope}=await import(pathToFileURL(path.join(relayPath,'src/interop/validate.ts')));
 const {RoutingRelay}=await import(pathToFileURL(path.join(relayPath,'src/interop/relay.ts')));
 const {receipts,retryBatch,deliveryPage}=await import(pathToFileURL(path.join(relayPath,'src/interop/transport-v2.mjs')));
 const students=['LAB-A','LAB-B'].map(id=>({id,name:'Lab '+id,status:'present',level:3,points:0,matches:0,wins:0,losses:0,refereed:0,notes:'Témoin '+id}));
 const base={classId:'LAB-C',createdAt:date,matchFormat:'normal',pointsWin:3,pointsLoss:1,maxRankDiff:3,courtCount:1,groupSize:4,sessionAttendance:students.map(s=>({studentId:s.id,status:'present',changedAt:date}))};
 const a={...base,id:'LAB-TT',name:'LAB tennis retire',mode:'atp',sport:'tennis-table',matches:[{id:'LAB-M1',tournamentId:'LAB-TT',playerAId:students[0].id,playerBId:students[1].id,scoreA:11,scoreB:6,playedAt:date,court:2}]};
 a.manualATP=appendMeeting([],atp(a,students),app);
 const b={...base,id:'LAB-BAD',name:'LAB badminton',mode:'classic',sport:'badminton',matches:[{id:'LAB-M2',tournamentId:'LAB-BAD',playerAId:students[0].id,playerBId:students[1].id,scoreA:11,scoreB:8,playedAt:date,court:1}]};
 const fixture={version:1,classes:[{id:'LAB-C',name:'LAB',createdAt:date,students}],tournaments:[a,b]};
 for(const [kind,engine,opts] of [['Chrome',chromium,{channel:'chrome',args:['--disable-background-networking']}],['WebKit',webkit,{}]]){
 const browser=await engine.launch(opts);try{const ctx=await browser.newContext({serviceWorkers:'block'});try{
 await ctx.route('**/*',r=>{const u=new URL(r.request().url()),f=path.resolve(root,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(u.origin!==origin||!f.startsWith(root+path.sep)||!fs.existsSync(f))return r.abort();return r.fulfill({path:f,...(/\.m?js$/.test(f)?{contentType:'text/javascript'}:{})})});
 let fail=true,partial=true,accept=true;const deposits=[],errors=[],relay=new RoutingRelay(),caps=['student-class-roster','attendance','individual-tournament','individual-result'];
 for(const appId of [app,'tableau-de-bord-eps','gestion-sns','eps-suite-relay'])relay.register({appId,version:'lab',capabilities:caps,registeredAt:date});
 await ctx.exposeFunction('labDeposit',async items=>{assert(items.every(e=>!held(e)));for(const e of items){const v=validateEnvelope(e);assert(v.ok,JSON.stringify(v.errors))}deposits.push(items);const states=items.map(e=>relay.publish(e).duplicate?'duplicate':'stored');if(fail)return{status:503,body:retryBatch(items)};if(partial){partial=false;states[states.length-1]='retry';return{status:409,body:receipts(items,409,states,relay.exportState())}}const status=states.includes('stored')?201:200;return{status,body:receipts(items,status,states,relay.exportState())}});
 await ctx.addInitScript(({key,fixture})=>{if(localStorage.getItem(key)===null)localStorage.setItem(key,JSON.stringify(fixture));window.epsLabV2={open:(id,mode)=>({appId:id,mode,active:true,subscription:'a'.repeat(64),deposit:items=>window.labDeposit(items)})}},{key:storeKey,fixture});
 const p=await ctx.newPage();p.setDefaultTimeout(15000);p.on('dialog',d=>accept?d.accept():d.dismiss());p.on('pageerror',e=>errors.push(e.message));
 const read=()=>p.evaluate(k=>JSON.parse(localStorage.getItem(k)),outbox),readStore=()=>p.evaluate(k=>JSON.parse(localStorage.getItem(k)),storeKey);
 const button=name=>p.getByRole('button',{name,exact:true}).first(),output=p.locator('[data-eps-v2]');
 await p.goto(origin+'/');await button('Préparer').click();await output.getByText(/File v2 en attente/).waitFor();
 const old=await read(),kept=old.manualRelay.queue.filter(held),eligible=old.manualRelay.queue.filter(e=>!held(e));assert.equal(kept.length,5);assert.equal(eligible.length,6);
 await p.locator('.class-card').first().click();await p.locator('.tournament-row').filter({hasText:'LAB tennis retire'}).click();await button('Retirer la rencontre du partage').click();await p.getByText(/État enregistré/).waitFor();
 const retired=await readStore();assert.equal(retired.tournaments[0].manualATP.at(-1).payload.status,'deleted');assert.deepEqual(retired.tournaments[0].matches,a.matches);
 await p.reload();await p.getByLabel('Rencontres retirées').waitFor();accept=false;await button('Préparer').click();await output.getByText(/Action annulée/).waitFor();assert.deepEqual(await read(),old);assert.equal(deposits.length,0);
 accept=true;await button('Préparer').click();await output.getByText(/Rencontres retirées exclues/).waitFor();
 const scoped=await read();assert.deepEqual(scoped.heldMeetings,['LAB-TT']);assert.deepEqual(scoped.manualRelay.queue,old.manualRelay.queue);assert.deepEqual(scoped.latest,old.latest);
 await button('Déposer').click();await output.getByText(/Arrêt/).waitFor();assert.deepEqual(await read(),scoped);assert.deepEqual(deposits[0],eligible);
 fail=false;await button('Déposer').click();await output.getByText(/Dépôts confirmés : 5/).waitFor();const part=await read();
 const remaining=eligible.at(-1),ordered=old.manualRelay.queue.filter(e=>held(e)||e.eventId===remaining.eventId);assert.deepEqual(part.manualRelay.queue,ordered);assert.deepEqual(part.latest,old.latest);assert.deepEqual(deposits[1],eligible);
 await button('Déposer').click();await output.getByText(/Dépôt confirmé/).waitFor();const done=await read();assert.deepEqual(done.manualRelay.queue,kept);assert.deepEqual(done.latest,old.latest);assert.deepEqual(deposits[2],[remaining]);
 await button('Déposer').click();await output.getByText(/Aucun dépôt/).waitFor();assert.equal(deposits.length,3);
 const deliveries=id=>deliveryPage({policy:{rules:[]},state:relay.exportState()},id,new URLSearchParams({after:'0'})).entries.filter(x=>x.type==='delivery');
 assert.equal(deliveries('tableau-de-bord-eps').length,6);assert(deliveries('tableau-de-bord-eps').every(x=>!held(x.envelope)));assert.equal(deliveries('gestion-sns').length,0);
 // A later old backup must not unlock an explicitly held history.
 await p.evaluate(({k,v})=>localStorage.setItem(k,JSON.stringify(v)),{k:storeKey,v:fixture});await p.reload();
 await button('Préparer').click();await output.getByText(/Rencontre retirée absente/).waitFor();assert.deepEqual(await read(),done);
 await button('Déposer').click();await output.getByText(/Rencontre retirée absente/).waitFor();assert.equal(deposits.length,3);assert.deepEqual(await read(),done);assert.deepEqual(errors,[]);
 console.log('PASS',kind,'actual TI UI retirement, user scope cancellation, preserve 5 held sports operations, 6 eligible only, lost ACK and partial ACK exact retry, no foreign delivery, old backup cannot release hold');
 }finally{await ctx.close()}}finally{await browser.close()}}
})().catch(e=>{console.error(e.stack);process.exitCode=1});
