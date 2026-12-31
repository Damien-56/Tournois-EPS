import {readScopedRosterFile,reviewScopedRoster,type RosterDecision} from "./integration/scoped-roster-import.mjs";
import { editActiveMembership, correctionOptions, membershipPairAllowed } from "./domain/rosterMembership";
import {PackagePanel} from './integration/PackagePanel'
import { PoolFile } from './integration/PoolFile'
import {poolResults} from './integration/pool-file.js'
import { FileMeeting } from './integration/FileMeeting'
import { ManualEPS } from "./ManualEPS";
import { useEffect, useMemo, useRef, useState } from "react";
import { uid } from "./domain/ids";
import type { Match, SchoolClass, Sport, Student, StudentStatus, Tournament, TournamentMode, TournamentStore } from "./domain/types";
import { STORAGE_KEY, downloadRaw, recoverStoreLocked, exportStore, importStore, loadStoreSnapshot, serializeStore, compareStoreRaw } from "./storage";
import {createLocalStoreWriter} from "./storage-writer.mjs";
import {flushSync} from "react-dom";
import { installIntegrationBridge } from "./integration";
import { createClassFromRoster, fetchInteropDocument, parseRosterEnvelope } from "./integration/epsInterop";
import { discoverLanHosts, fetchLanState, flushQueuedLanActions, hasNativeLanHost, publishLanState, queueLanAction, readLanActions, sendLanAction, startLanHost, stopLanHost, type LanAction, type LanInfo, type LanPeer, type LanRole } from "./lan";
import { LanQrCode } from "./LanQrCode";
import { getPouleCourt, isAtpMatchAllowed, splitIntoGroups } from "./domain/rules";
import { getClassPerformance, getTargetScore, recalculateClassStats } from "./domain/stats";
import { isValidMatchResult, replaceTournamentMatch } from "./domain/matches";
import { useEpsTheme } from "./theme";
import { applyPwaUpdate, installPwa, PWA_VERSION_LABEL, usePwaStatus } from "./pwa";
import { mergeStudentClassRoster, collectIndividualStore, withdrawnTennisMeetings } from "./integration/relay";
import { captureSessionAttendance, sessionPresent, setSessionAttendance, assertAttendanceRestore, cancelTournamentMatch } from "./domain/sessionAttendance";
import {readInbox,stageInbox,pendingInboxReceipt,markInboxApplied,attendanceCandidate,createRelayPort,type RelayEnvelope} from './integration/relay-inbox.mjs';

const sampleNames = ["Camille", "Noah", "Jules", "Inès", "Lina", "Hugo", "Zoé", "Louis"];
const newStudent = (name: string): Student => ({ id: uid("student"), name, level: 3, status: "present", points: 0, matches: 0, wins: 0, losses: 0, refereed: 0 });

function App() {
  const [initial] = useState<{store?:TournamentStore;raw:string|null}>(() => {
    try { return loadStoreSnapshot(); }
    catch {
      try { return { raw: localStorage.getItem(STORAGE_KEY) }; }
      catch { return { raw: null }; }
    }
  });
  if (!initial.store) return <Recovery original={initial.raw} />;
  return <TournamentApp initial={initial.store} initialRaw={initial.raw} />;
}

function confirmRestore(next: TournamentStore) {
  return window.confirm(`Remplacer les données locales par cette sauvegarde (${next.classes.length} classes, ${next.tournaments.length} tournois, ${next.tournaments.reduce((n,t) => n + t.matches.length, 0)} matchs) ?`);
}

function Recovery({ original }: { original: string | null }) {
  const [error, setError] = useState("");
  async function recover(file: File) {
    if (original === null) return;
    try {
      const next = await importStore(file);
      if (!confirmRestore(next)) return;
      await recoverStoreLocked(original, next);
      window.location.reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Récupération impossible.");
    }
  }
  return <main className="app-shell"><section className="panel">
    <h1>Stockage local illisible</h1>
    <p>Les écritures automatiques sont suspendues. Vérifiez le stockage puis rechargez la page.</p>
    {original !== null && <>
      <p>Conservez le fichier brut en lieu sûr. Une copie locale sera aussi conservée avant le remplacement.</p>
      <button onClick={() => downloadRaw(original)}>Télécharger le fichier brut</button>
      <label>Restaurer une sauvegarde<input type="file" accept=".json,application/json" onChange={event => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        if (file) void recover(file);
      }} /></label>
    </>}
    {error && <p role="alert">{error}</p>}
  </section></main>;
}

const manualBuild = import.meta.env.VITE_MANUAL_POOLS === '1';

function TournamentApp({ initial, initialRaw }: { initial: TournamentStore; initialRaw: string|null }) {
  const [store, setStore] = useState(initial);
  const manual = manualBuild || store.tournaments.some(t => !!t.poolFile || !!t.manualATP) || store.classes.some(c => !!c.manualTables||!!c.manualTablesArchive?.length);
  const persisted = useRef(initial);
  const [writer] = useState(()=>createLocalStoreWriter(initialRaw,{read:()=>localStorage.getItem(STORAGE_KEY),commit:compareStoreRaw}));
  const storageWarned=useRef(false);
  const [screen, setScreen] = useState<"home" | "settings" | "class" | "tournament">("home");
  const [classView, setClassView] = useState<"usage" | "setup">("usage");
  const [classId, setClassId] = useState<string>();
  const [tournamentId, setTournamentId] = useState<string>();
  const [newClassName, setNewClassName] = useState("");
  const [studentText, setStudentText] = useState("");
  const [mode, setMode] = useState<TournamentMode>("classic");
  const [sport, setSport] = useState<Sport>("badminton");
  const [tournamentName, setTournamentName] = useState("");
  const [message, setMessage] = useState("");
  const [rosterBusy,setRosterBusy]=useState(false),[rosterPassword,setRosterPassword]=useState(""),[rosterNotice,setRosterNotice]=useState("");
  const [lanRole, setLanRole] = useState<LanRole>("standalone");
  const [lanInfo, setLanInfo] = useState<LanInfo>();
  const [joinUrl, setJoinUrl] = useState("");
  const [lanError, setLanError] = useState("");
  const [lanActionCursor, setLanActionCursor] = useState(0);
  const [lanPeers, setLanPeers] = useState<LanPeer[]>([]);
  const [interopUrl, setInteropUrl] = useState("");
  const storeRef = useRef(store);
  const integrationNotifyRef = useRef<((snapshot: TournamentStore) => void) | undefined>(undefined);
  const latestEPS = useRef(store);
  latestEPS.current = store;
  storeRef.current = store;

  async function persistSnapshot(next:TournamentStore, guard?:()=>boolean, backup=false, allowJournalChange=false,allowInboxChange=false) {
    if(!allowJournalChange&&JSON.stringify(persisted.current.epsScopedRosterJournalV1)!==JSON.stringify(next.epsScopedRosterJournalV1))throw Error("Journal des effectifs différent. Aucun remplacement implicite.");
    if(!allowInboxChange&&persisted.current.epsRelayInboxV2!==next.epsRelayInboxV2)throw Error("Journal de réception différent. Aucun remplacement implicite.");
    await writer.write(serializeStore(next),{guard,backup});
    persisted.current=next;
  }
  async function replacePersisted(next:TournamentStore,base:TournamentStore,backup=false,allowJournalChange=false,allowInboxChange=false,extraGuard?:()=>boolean) {
    await writer.settle();
    if(storeRef.current!==base||writer.isBlocked())throw Error("État modifié. Recommencez ou sauvegardez avant rechargement.");
    if(persisted.current!==base)await persistSnapshot(base,()=>storeRef.current===base);
        if(backup&&!allowInboxChange&&base.epsRelayInboxV2!==undefined){
      if(next.epsRelayInboxV2!==undefined&&next.epsRelayInboxV2!==base.epsRelayInboxV2)throw Error("Historique de réception divergent. Rapprochement explicite requis.");
      next={...next,epsRelayInboxV2:base.epsRelayInboxV2};
    }
    if(backup)assertAttendanceRestore(base,next);
    await persistSnapshot(next,()=>storeRef.current===base&&(!extraGuard||extraGuard()),backup,allowJournalChange,allowInboxChange);
    if(storeRef.current!==base){writer.suspend();throw Error("État local modifié. Exportez votre travail puis rechargez.");}
    flushSync(()=>setStore(next));
  }

  const relayPort=createRelayPort({relayInbox:()=>storeRef.current.epsRelayInboxV2??null,storedProject:()=>storeRef.current,settle:()=>writer.settle(),
    write:async(_project,opts)=>{const base=storeRef.current;if((base.epsRelayInboxV2??null)!==opts.expectedInbox)throw Error('Journal modifié. Rechargez.');await replacePersisted({...base,epsRelayInboxV2:opts.relayInbox},base,false,false,true,opts.guard);}},localStorage);
  async function stageRelayReceipt(e:RelayEnvelope){
    const base=storeRef.current,raw=base.epsRelayInboxV2??null,next=JSON.stringify(stageInbox(raw,e));
    if(next!==raw)await replacePersisted({...base,epsRelayInboxV2:next},base,false,false,true);
    if(storeRef.current.epsRelayInboxV2!==next)throw Error('Réception non confirmée.');
  }
  async function reviewRelayReceipt(id:string){
    if(lanRole!=='standalone'||rosterBusy)return;const base=storeRef.current,raw=base.epsRelayInboxV2??null;setRosterBusy(true);setRosterNotice('');
    try{
      const receipt=pendingInboxReceipt(raw,id),e=receipt.envelope;let candidate:TournamentStore,duplicate=false,description:string;
      if(e.resource==='student-class-roster'){
        if(e.sourceApp!=='tableau-de-bord-eps'||!e.entityId.startsWith('pp-roster-v2/'))throw Error('Effectifs historiques à rapprocher. Réception conservée.');
        let plan:ReturnType<typeof reviewScopedRoster>|undefined;const decisions:RosterDecision[]=[];
        for(let i=0;i<10000;i++){try{plan=reviewScopedRoster(base,[e],mergeStudentClassRoster,decisions);break}catch(error){const witness=(error as {rosterConflict?:{kind:string,id:string,current:string,incoming:string}}).rosterConflict;if(!witness)throw error;const answer=window.prompt('Effectif '+witness.kind+' : '+witness.id+'\nActuel : '+witness.current+'\nReçu : '+witness.incoming+'\n1 = conserver ; 2 = accepter ; Annuler = aucun changement.');if(answer===null){setRosterNotice('Réception conservée en attente.');return}if(answer!=='1'&&answer!=='2')throw Error('Choix invalide.');decisions.push({witness,choice:answer==='1'?'keep':'accept'});}}
        if(!plan)throw Error('Trop de décisions pour ce paquet.');candidate=plan.candidate;duplicate=JSON.stringify(candidate)===JSON.stringify(base);
        description=(duplicate?'Rapprocher cette réception déjà appliquée':'Importer les effectifs ciblés PP')+' ? Classes : '+plan.counts.classes+' ; élèves : '+plan.counts.students+'. Les anciennes rencontres et adhésions seront conservées.';
      }else{
        const plan=attendanceCandidate(base,receipt);candidate=plan.candidate;duplicate=plan.duplicate;
        description='Appliquer la présence à l’appel courant de '+plan.className+' : '+plan.studentName+' ('+plan.status+') ? Session source : '+plan.sessionId+'. Aucun match ni ancien résultat modifié.';
      }
      if(!window.confirm(description)){setRosterNotice('Réception conservée en attente.');return}
      if(storeRef.current!==base)throw Error('État modifié. Recommencez.');
      const next=JSON.stringify(markInboxApplied(raw,id,{projectId:'tournois-sport-individuel',kind:e.resource==='attendance'?'attendance':'roster',duplicate}));
      await replacePersisted({...candidate,epsRelayInboxV2:next},base,true,e.resource==='student-class-roster',true);
      setRosterNotice('Réception confirmée et relue.');
    }catch(error){setRosterNotice(error instanceof Error?error.message:'Réception impossible.');}finally{setRosterBusy(false)}
  }
  async function importScopedRoster(file:File,password:string) {
    if(lanRole!=="standalone"||rosterBusy)return;
    const base=storeRef.current;setRosterBusy(true);setRosterNotice("");
    try{
      const events=await readScopedRosterFile(file,password);
      const decisions:RosterDecision[]=[];
      let plan:ReturnType<typeof reviewScopedRoster>|undefined;
      for(let i=0;i<10000;i++){
        if(storeRef.current!==base)throw Error("État modifié. Recommencez.");
        try{plan=reviewScopedRoster(base,events,mergeStudentClassRoster,decisions);break}
        catch(error){
          const witness=(error as {rosterConflict?:{kind:string,id:string,current:string,incoming:string}}).rosterConflict;
          if(!witness)throw error;
          const answer=window.prompt("Effectif "+witness.kind+" : "+witness.id+"\nActuel : "+witness.current+"\nReçu : "+witness.incoming+"\n1 = conserver actuel ; 2 = accepter reçu ; Annuler = annuler le fichier.");
          if(answer===null){setRosterNotice("Import annulé. Base inchangée.");return}
          if(answer!=="1"&&answer!=="2")throw Error("Choix invalide. Import annulé.");
          decisions.push({witness,choice:answer==="1"?"keep":"accept"});
        }
      }
      if(!plan)throw Error("Trop de décisions pour ce paquet.");
      if(JSON.stringify(plan.candidate)===JSON.stringify(base)){setRosterNotice("Paquet déjà enregistré. Aucun doublon.");return}
      if(!window.confirm("Importer les effectifs ciblés PP ? Classes modifiées : "+plan.counts.classes+" ; élèves modifiés : "+plan.counts.students+". Les anciennes rencontres et adhésions seront conservées.")){setRosterNotice("Import annulé. Base inchangée.");return}
      await replacePersisted(plan.candidate,base,true,true);
      setRosterNotice("Effectifs enregistrés et relus. Aucun envoi.");
    }catch(error){setRosterNotice(error instanceof Error?error.message:"Import impossible.")}
    finally{setRosterBusy(false)}
  }
  useEffect(() => {
    if (store === persisted.current) return;
    void persistSnapshot(store).catch(error=>{const message=(error instanceof Error?error.message:"Modifications non enregistrées.")+" Exportez votre sauvegarde avant de recharger.";setMessage(message);if(!storageWarned.current){storageWarned.current=true;window.alert(message);}});
  }, [store,writer]);
  useEffect(() => {
    integrationNotifyRef.current = installIntegrationBridge(() => storeRef.current, (snapshot) => setStore(snapshot));
    return () => {
      integrationNotifyRef.current = undefined;
      delete window.tournoisSportIndividuel;
    };
  }, []);
  useEffect(() => { integrationNotifyRef.current?.(store); }, [store]);
  useEffect(() => {
    if (lanRole !== "master" || !lanInfo) return;
    void writer.settle().then(()=>{if(writer.isBlocked()||persisted.current!==store||storeRef.current!==store)return;return publishLanState(store);}).catch((error) => setLanError(error instanceof Error ? error.message : "Publication locale impossible"));
  }, [store, lanInfo, lanRole]);
  useEffect(() => {
    if (lanRole !== "client" || !joinUrl) return;
    let cancelled = false;
    const poll = async () => { try { await flushQueuedLanActions(joinUrl); const snapshot = await fetchLanState(joinUrl); if (!cancelled) setStore(snapshot); setLanError(""); } catch (error) { if (!cancelled) setLanError(error instanceof Error ? error.message : "Connexion locale interrompue"); } };
    void poll(); const timer = window.setInterval(poll, 1800);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [joinUrl, lanRole]);
  useEffect(() => {
    if (lanRole !== "master" || !lanInfo) return;
    let cancelled = false;
    const poll = async () => {
      try {
        const actions = await readLanActions(lanActionCursor);
        for (const item of actions) {
          const action = JSON.parse(item.action) as { type?: string; payload?: Record<string, unknown> };
          if (!cancelled && action.payload) setStore((current) => applyLanAction(current, action));
          if (!cancelled) setLanActionCursor(item.sequence);
        }
      } catch (error) { if (!cancelled) setLanError(error instanceof Error ? error.message : "Lecture des actions locales impossible"); }
    };
    const timer = window.setInterval(poll, 1500); void poll();
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [lanInfo, lanRole, lanActionCursor]);

  const activeClass = store.classes.find((item) => item.id === classId);
  const activeTournament = store.tournaments.find((item) => item.id === tournamentId);

  const updateClass = (updated: SchoolClass) => {
    const ids = new Set(updated.students.map(s => s.id));
    if (store.tournaments.some(t => t.classId === updated.id && t.matches.some(m =>
      !ids.has(m.playerAId) || !ids.has(m.playerBId) || (m.refereeId !== undefined && !ids.has(m.refereeId))))) {
      window.alert("Ce participant figure dans l’historique des matchs. Conservez sa fiche et modifiez sa présence.");
      return;
    }
    setStore((current) => ({ ...current, classes: current.classes.map((item) => item.id === updated.id ? updated : item) }));
  };
  const updateTournament = (updated: Tournament) => setStore((current) => ({ ...current, tournaments: current.tournaments.map((item) => item.id === updated.id ? updated : item) }));

  const notify = (text: string) => { setMessage(text); window.setTimeout(() => setMessage(""), 2600); };
  const openClass = (id: string, view: "usage" | "setup" = "usage") => { setClassId(id); setClassView(view); setScreen("class"); };
  const openSettings = () => setScreen("settings");
  const openTournament = (id: string) => { setTournamentId(id); setScreen("tournament"); };

  const createClass = () => {
    const name = newClassName.trim();
    if (!name) return;
    const item: SchoolClass = { id: uid("class"), name, students: [], createdAt: new Date().toISOString() };
    setStore((current) => ({ ...current, classes: [...current.classes, item] }));
    setNewClassName(""); openClass(item.id, "setup");
  };

  const addStudents = () => {
    if (!activeClass) return;
    const names = studentText.split(/\r?\n/).map((name) => name.trim()).filter(Boolean);
    if (!names.length) return;
    updateClass({ ...activeClass, students: [...activeClass.students, ...names.map(newStudent)] });
    setStudentText(""); notify(`${names.length} élève(s) ajouté(s)`);
  };

  const createTournament = () => {
    if (!activeClass) return;
    const item: Tournament = { id: uid("tournament"), classId: activeClass.id, name: tournamentName.trim() || `Tournoi ${mode === "atp" ? "ATP" : mode === "poule" ? "Poules" : "Classique"}`, sport, mode, createdAt: new Date().toISOString(), pointsWin: 3, pointsLoss: 1, maxRankDiff: 3, courtCount: 2, groupSize: 4, matchFormat: "normal", targetScore: 21, matches: [], sessionAttendance:captureSessionAttendance(activeClass) };
    setStore((current) => ({ ...current, tournaments: [...current.tournaments, item] }));
    setTournamentName(""); openTournament(item.id);
  };

  const seedDemo = () => {
    const demoClass: SchoolClass = { id: uid("class"), name: "4e EPS — Démonstration", createdAt: new Date().toISOString(), students: sampleNames.map(newStudent) };
    const demoTournament: Tournament = { id: uid("tournament"), classId: demoClass.id, name: "Badminton — séance 1", mode: "poule", createdAt: new Date().toISOString(), pointsWin: 3, pointsLoss: 1, maxRankDiff: 3, courtCount: 2, groupSize: 4, matchFormat: "normal", matches: [],sessionAttendance:captureSessionAttendance(demoClass) };
    setStore((current) => ({ ...current, classes: [...current.classes, demoClass], tournaments: [...current.tournaments, demoTournament] }));
    openTournament(demoTournament.id); notify("Exemple EPS ajouté");
  };

  const importInteropUrl = async () => {
    try {
      const envelope = await fetchInteropDocument(interopUrl);
      const roster = parseRosterEnvelope(envelope);
      if (!roster) throw new Error("Cet échange EPS ne contient pas de liste d’élèves exploitable.");
      const importedClass = createClassFromRoster(roster, envelope.sourceApp);
      setStore((current) => ({ ...current, classes: [...current.classes, importedClass] }));
      setInteropUrl("");
      notify(`Classe importée depuis ${envelope.sourceApp}`);
    } catch (error) { notify(error instanceof Error ? error.message : "Import EPS impossible"); }
  };

  if (screen === "settings") return <SettingsScreen classes={store.classes} tournaments={store.tournaments} newClassName={newClassName} setNewClassName={setNewClassName} createClass={createClass} seedDemo={seedDemo} onBack={() => setScreen("home")} onOpenClass={(id) => openClass(id, "setup")} onExport={() => exportStore(store)} onImport={async (file) => { try { const base=storeRef.current; const next = await importStore(file); if (!confirmRestore(next)) return; await replacePersisted(next,base,true); notify("Sauvegarde importée"); } catch (error) { notify(error instanceof Error ? error.message : "Import impossible"); } }} interopUrl={interopUrl} onInteropUrlChange={setInteropUrl} onImportInterop={() => void importInteropUrl()} message={message} role={lanRole} info={lanInfo} peers={lanPeers} joinUrl={joinUrl} error={lanError} nativeAvailable={hasNativeLanHost()} onDiscover={async () => { try { const peers = await discoverLanHosts(); setLanPeers(peers); if (!peers.length) setLanError("Aucune tablette maître trouvée sur ce Wi‑Fi"); else setLanError(""); } catch (error) { setLanError(error instanceof Error ? error.message : "Découverte locale indisponible"); } }} onStart={async () => { try { const info = await startLanHost(); setLanInfo(info); setLanRole("master"); setLanError(""); notify("Tablette maître active sur le réseau local"); } catch (error) { setLanError(error instanceof Error ? error.message : "Impossible de démarrer le réseau local"); } }} onStop={async () => { await stopLanHost(); setLanInfo(undefined); setLanRole("standalone"); notify("Mode local arrêté"); }} onJoin={async () => { try { const snapshot = await fetchLanState(joinUrl.trim()); setStore(snapshot); setLanRole("client"); setLanError(""); notify("Tablette connectée à la séance"); } catch (error) { setLanError(error instanceof Error ? error.message : "Connexion locale impossible"); } }} onJoinUrlChange={setJoinUrl} />;
  if (screen === "class" && activeClass) return <ClassScreen classItem={activeClass} tournaments={store.tournaments.filter((item) => item.classId === activeClass.id)} view={classView} studentText={studentText} setStudentText={setStudentText} addStudents={addStudents} updateClass={updateClass} onBack={() => setScreen(classView === "setup" ? "settings" : "home")} onOpenSetup={() => openClass(activeClass.id, "setup")} onOpenUsage={() => openClass(activeClass.id, "usage")} onSettings={openSettings} onOpenTournament={openTournament} mode={mode} setMode={setMode} sport={sport} setSport={setSport} tournamentName={tournamentName} setTournamentName={setTournamentName} createTournament={createTournament} poolControl={manual && lanRole==="standalone" && <><PoolFile key={"pool-" + activeClass.id} team={activeClass} store={store} apply={async(next,id)=>{await replacePersisted(next,store);openTournament(id)}}/><FileMeeting key={"meeting-" + activeClass.id} team={activeClass} store={store} update={next=>replacePersisted(next,store)}/></>}/>;
  if (screen === "tournament" && activeClass && activeTournament) return <TournamentScreen classItem={activeClass} tournament={activeTournament} allTournaments={store.tournaments.filter((item) => item.classId === activeClass.id)} updateClass={updateClass} updateTournament={updateTournament} onBack={() => setScreen("class")} onSettings={openSettings} notify={notify} lanRole={lanRole} joinUrl={joinUrl} poolControl={manual && lanRole==="standalone" && <><PoolFile key={"pool-" + activeClass.id} team={activeClass} store={store} current={activeTournament} apply={async(next,id)=>{await replacePersisted(next,store);openTournament(id)}}/><FileMeeting key={"meeting-" + activeTournament.id} team={activeClass} store={store} current={activeTournament} update={next=>replacePersisted(next,store)}/></>}/>;

  return <main className="app-shell">
    <Header onMenu={openSettings} />
    {manual && lanRole==="standalone" && <PackagePanel/>}
    {lanRole==="standalone"&&<ManualEPS app="tournois-sport-individuel" scope={lanRole} current={()=>storeRef.current===store} collect={held=>collectIndividualStore(store,held)} withdrawn={withdrawnTennisMeetings(store)} stage={stageRelayReceipt} port={relayPort} />}
    {location.origin==="https://eps-lab.invalid"&&lanRole==="standalone"&&<section className="panel" aria-label="Réceptions EPS"><h2>Réceptions EPS en attente</h2><p>{readInbox(store.epsRelayInboxV2??null).receipts.filter(r=>r.status==='pending').length} réception(s) en attente</p><fieldset disabled={rosterBusy}>{readInbox(store.epsRelayInboxV2??null).receipts.filter(r=>r.status==='pending').map(r=><p key={r.envelope.eventId}>{r.envelope.sourceApp} / {r.envelope.resource} / révision {r.envelope.revision} {' '}{r.envelope.resource==='attendance'||r.envelope.sourceApp==='tableau-de-bord-eps'&&r.envelope.entityId.startsWith('pp-roster-v2/')?<button type="button" data-receipt={r.envelope.eventId} onClick={()=>void reviewRelayReceipt(r.envelope.eventId)}>Examiner</button>:<span>Rapprochement historique requis.</span>}</p>)}</fieldset></section>}
    {lanRole==="standalone" && <section className="panel" aria-label="Effectifs ciblés PP"><h2>Importer des effectifs ciblés PP</h2><p className="muted">Fichier local uniquement, destiné à Tournois individuel. Origine déclarée ; contrôlez le fichier reçu.</p><fieldset disabled={rosterBusy}><label>Mot de passe du fichier <input type="password" autoComplete="off" value={rosterPassword} onChange={event=>setRosterPassword(event.target.value)} /></label><label>Choisir le fichier des effectifs <input type="file" accept=".json,application/json" onChange={event=>{const f=event.currentTarget.files?.[0],pass=rosterPassword;event.currentTarget.value="";setRosterPassword("");if(f)void importScopedRoster(f,pass)}} /></label></fieldset>{rosterNotice&&<p role="status">{rosterNotice}</p>}</section>}
    <section className="hero"><div><p className="eyebrow">ESPACE D’USAGE</p><h1>Mes séances EPS</h1><p className="hero-copy">Ouvrez une classe, préparez l’appel et lancez vos tournois. Les réglages de l’application sont accessibles depuis le menu.</p></div><div className="hero-mark">🏆</div></section>
    <div className="grid home-grid">
      <section className="panel" data-eps-color="olive"><div className="section-title"><div><p className="eyebrow">ESPACE ENSEIGNANT</p><h2>Mes classes</h2></div><span className="count-pill">{store.classes.filter((item) => item.active !== false).length}</span></div>
        {!store.classes.length && <div className="empty"><strong>Aucune classe prête pour une séance.</strong><span>Ouvrez les réglages pour créer une classe ou charger l’exemple EPS.</span><button className="primary" onClick={openSettings}>Ouvrir les réglages</button></div>}
        <div className="class-list">{store.classes.filter((item) => item.active !== false).map((item) => <button className="class-card" key={item.id} onClick={() => openClass(item.id, "usage")}><span className="class-icon">{item.name.slice(0, 1).toUpperCase()}</span><span><strong>{item.name}</strong><small>{item.students.filter((student) => student.active !== false).length} élève(s) · {store.tournaments.filter((t) => t.classId === item.id).length} tournoi(s) · Ouvrir la séance</small></span><span className="arrow">›</span></button>)}</div>
      </section>
      <section className="panel guide-panel" data-eps-color="turquoise"><div className="section-title"><div><p className="eyebrow">POUR COMMENCER</p><h2>Trois modes de tournoi</h2></div></div><ModeCard mode="atp" title="ATP" text="Défis par proximité de classement, points et badges." /><ModeCard mode="classic" title="Classique" text="Championnat toutes rondes, idéal pour les sports collectifs." /><ModeCard mode="poule" title="Poules" text="Répartition par terrains, matchs et montées/descentes." /><div className="offline-note">✓ 100 % local · sans abonnement · sans publicité</div></section>
    </div>
    {message && <div className="toast">{message}</div>}
  </main>;
}

function applyLanAction(store: TournamentStore, action: { type?: string; payload?: Record<string, unknown> }): TournamentStore {
  if (action.type === "delete-match") return deleteMatchAction(store, action.payload || {});
  if (action.type === "update-match") return updateMatchAction(store, action.payload || {});
  return applyMatchAction(store, action.payload || {});
}

function applyMatchAction(store: TournamentStore, payload: Record<string, unknown>): TournamentStore {
  const classId = String(payload.classId || ""); const tournamentId = String(payload.tournamentId || "");
  const match = payload.match as Match | undefined;
  if (!match || !classId || !tournamentId) return store;
  const tournament = store.tournaments.find((item) => item.id === tournamentId); const schoolClass = store.classes.find((item) => item.id === classId);
  const referee = match.refereeId ? schoolClass?.students.find((student) => student.id === match.refereeId) : undefined;
  const playersExist = schoolClass?.students.some((student) => student.id === match.playerAId) && schoolClass?.students.some((student) => student.id === match.playerBId);
  if (!tournament || tournament.poolFile || tournament.manualATP || tournament.classId !== classId || !schoolClass || match.tournamentId !== tournamentId || !playersExist || (match.refereeId && !referee) || !isValidMatchResult(match) || tournament.matches.some((item) => item.id === match.id)||tournament.deletedMatches?.some(x=>x.match.id===match.id)) return store;
  const tournaments = store.tournaments.map((item) => item.id === tournamentId ? { ...item, matches: [...item.matches, match] } : item);
  return { ...store, classes: store.classes.map((item) => item.id === classId ? recalculateClassStats(item, tournaments) : item), tournaments };
}

function updateMatchAction(store: TournamentStore, payload: Record<string, unknown>): TournamentStore {
  const classId = String(payload.classId || "");
  const tournamentId = String(payload.tournamentId || "");
  const match = payload.match as Match | undefined;
  if (!match || !classId || !tournamentId || match.tournamentId !== tournamentId || !isValidMatchResult(match)) return store;
  const tournament = store.tournaments.find((item) => item.id === tournamentId);
  const schoolClass = store.classes.find((item) => item.id === classId);
  const playersExist = schoolClass?.students.some((student) => student.id === match.playerAId) && schoolClass?.students.some((student) => student.id === match.playerBId);
  const refereeValid = !match.refereeId || schoolClass?.students.some((student) => student.id === match.refereeId);
  if (!tournament || tournament.poolFile || tournament.manualATP || tournament.classId !== classId || !schoolClass || !playersExist || !refereeValid) return store;
  const updatedTournament = replaceTournamentMatch(tournament, match);
  if (!updatedTournament) return store;
  const tournaments = store.tournaments.map((item) => item.id === tournamentId ? updatedTournament : item);
  return { ...store, classes: store.classes.map((item) => item.id === classId ? recalculateClassStats(item, tournaments) : item), tournaments };
}

function deleteMatchAction(store: TournamentStore, payload: Record<string, unknown>): TournamentStore {
  const classId = String(payload.classId || "");
  const tournamentId = String(payload.tournamentId || "");
  const matchId = String(payload.matchId || "");
  if (!classId || !tournamentId || !matchId) return store;
  const tournament=store.tournaments.find(t=>t.id===tournamentId&&t.classId===classId);
  if(!tournament||tournament.poolFile||tournament.manualATP||!tournament.matches.some(m=>m.id===matchId))return store;
  const cancelled=cancelTournamentMatch(tournament,matchId,typeof payload.deletedAt==="string"&&Number.isFinite(Date.parse(payload.deletedAt))?payload.deletedAt:new Date().toISOString());
  const tournaments = store.tournaments.map((item) => item.id === tournamentId ? cancelled : item);
  return { ...store, classes: store.classes.map((item) => item.id === classId ? recalculateClassStats(item, tournaments) : item), tournaments };
}

function LanPanel({ role, info, peers, joinUrl, error, nativeAvailable, onDiscover, onStart, onStop, onJoin, onJoinUrlChange }: { role: LanRole; info?: LanInfo; peers: LanPeer[]; joinUrl: string; error: string; nativeAvailable: boolean; onDiscover: () => void; onStart: () => void; onStop: () => void; onJoin: () => void; onJoinUrlChange: (value: string) => void }) {
  return <section className="lan-panel" data-eps-color="tangerine"><div className="lan-copy"><p className="eyebrow">MODE MULTI-TABLETTES</p><h2>Réseau local EPS</h2><p>Une tablette maître conserve les données et les autres tablettes se connectent directement sur le Wi‑Fi de la séance.</p><div className="lan-badges"><span className={role === "master" ? "active" : ""}>● Maître</span><span className={role === "client" ? "active" : ""}>● Cliente</span><span>● Sans Internet</span></div></div><div className="lan-actions">{role === "master" && info ? <div className="lan-share"><LanQrCode value={info.joinUrl} /><div><div className="lan-address"><small>Adresse à communiquer ou scanner</small><strong>{info.joinUrl}</strong></div><button className="secondary" onClick={onStop}>Arrêter le réseau</button></div></div> : <><button className="primary" onClick={onStart}>Démarrer comme maître</button><div className="join-row"><input value={joinUrl} onChange={(event) => onJoinUrlChange(event.target.value)} placeholder="http://192.168.x.x:8765" /><button className="secondary" onClick={onJoin}>Rejoindre</button></div><button className="discover-button" onClick={onDiscover} disabled={!nativeAvailable}>⌁ Rechercher une tablette maître</button>{!!peers.length && <div className="lan-peers">{peers.map((peer) => <button className="lan-peer" key={peer.joinUrl} onClick={() => onJoinUrlChange(peer.joinUrl)}><strong>{peer.name}</strong><small>{peer.address}:{peer.port}</small></button>)}</div>}<small className="lan-hint">{nativeAvailable ? "Recherche automatique disponible sur Android." : "Le serveur maître sera fourni par la version Android."}</small></>}{error && <span className="lan-error">{error}</span>}</div></section>;
}

function SettingsScreen({ classes, tournaments, newClassName, setNewClassName, createClass, seedDemo, onBack, onOpenClass, onExport, onImport, interopUrl, onInteropUrlChange, onImportInterop, message, role, info, peers, joinUrl, error, nativeAvailable, onDiscover, onStart, onStop, onJoin, onJoinUrlChange }: { classes: SchoolClass[]; tournaments: Tournament[]; newClassName: string; setNewClassName: (value: string) => void; createClass: () => void; seedDemo: () => void; onBack: () => void; onOpenClass: (id: string) => void; onExport: () => void; onImport: (file: File) => void; interopUrl: string; onInteropUrlChange: (value: string) => void; onImportInterop: () => void; message: string; role: LanRole; info?: LanInfo; peers: LanPeer[]; joinUrl: string; error: string; nativeAvailable: boolean; onDiscover: () => void; onStart: () => void; onStop: () => void; onJoin: () => void; onJoinUrlChange: (value: string) => void }) {
  return <main className="app-shell">
    <Header onMenu={onBack} menuLabel="← Usage" />
    <div className="subbar"><button className="back" onClick={onBack}>← Interface d’usage</button><span>Réglages de l’application</span></div>
    <section className="page-heading"><div><p className="eyebrow">MISE EN PLACE & RÉGLAGES</p><h1>Configurer Tournois EPS</h1><p>Préparez les classes, les sauvegardes et le réseau avant de revenir à l’interface de séance.</p></div></section>
    <LanPanel role={role} info={info} peers={peers} joinUrl={joinUrl} error={error} nativeAvailable={nativeAvailable} onDiscover={onDiscover} onStart={onStart} onStop={onStop} onJoin={onJoin} onJoinUrlChange={onJoinUrlChange} />
    <div className="grid content-grid">
      <section className="panel"><div className="section-title"><div><p className="eyebrow">DONNÉES DE DÉPART</p><h2>Classes et effectifs</h2></div><span className="count-pill">{classes.length}</span></div><p className="muted">Créez une classe et préparez les élèves avant d’ouvrir une séance.</p><div className="class-list">{classes.map((item) => <button className="class-card" key={item.id} onClick={() => onOpenClass(item.id)}><span className="class-icon">{item.name.slice(0, 1).toUpperCase()}</span><span><strong>{item.name}</strong><small>{item.students.length} élève(s) · {tournaments.filter((tournament) => tournament.classId === item.id).length} tournoi(s) · Configurer</small></span><span className="arrow">›</span></button>)}</div><div className="create-row"><input value={newClassName} onChange={(event) => setNewClassName(event.target.value)} onKeyDown={(event) => event.key === "Enter" && createClass()} placeholder="Nom de la classe (ex. 5e B)" /><button className="primary" onClick={createClass}>+ Créer</button></div><button className="link-button" onClick={seedDemo}>Charger un exemple EPS</button></section>
      <section className="panel"><div className="section-title"><div><p className="eyebrow">SAUVEGARDES</p><h2>Exporter et intégrer</h2></div></div><p className="muted">Les données restent locales. Utilisez l’export JSON pour une sauvegarde ou un échange avec les autres applications EPS.</p><div className="settings-actions"><button className="primary" onClick={onExport}>Exporter la sauvegarde</button><label className="button-like settings-import">Importer une sauvegarde<input type="file" accept="application/json" onChange={(event) => { const file = event.target.files?.[0]; if (file) onImport(file); event.currentTarget.value = ""; }} /></label></div><div className="integration-note"><strong>Contrat EPS disponible</strong><small>Les échanges utilisent l’enveloppe JSON versionnée `eps.interop-envelope`. Les données personnelles ne sont importées qu’après votre action.</small></div><div className="interop-panel"><span className="eyebrow">IMPORTER DEPUIS UNE APPLICATION EPS</span><h3>Charger une classe ou un groupe</h3><p>Collez une URL HTTPS publiée par Gestion SNS, le tableau de bord EPS ou une autre application partenaire.</p><div className="interop-actions"><input value={interopUrl} onChange={(event) => onInteropUrlChange(event.target.value)} placeholder="https://…/eps-interop.json" aria-label="URL d’échange EPS" /><button className="secondary" disabled={!interopUrl.trim()} onClick={onImportInterop}>Charger</button></div></div></section>
    </div>
    {message && <div className="toast">{message}</div>}
  </main>;
}

function ThemeSelector({ compact = false }: { compact?: boolean }) {
  const { mode, persistent, setTheme } = useEpsTheme();
  return <div className={`theme-selector${compact ? " compact" : ""}`} role="group" aria-label="Thème de l’interface">
    <span className="theme-selector-label">Thème</span>
    <button type="button" aria-pressed={mode === "light"} onClick={() => setTheme("light")}>☀ Clair</button>
    <button type="button" aria-pressed={mode === "dark"} onClick={() => setTheme("dark")}>◐ Sombre</button>
    {!persistent && <p className="theme-selector-status">Choix appliqué pour cette session ; la mémorisation est indisponible.</p>}
  </div>;
}

function PwaStatusPanel() {
  const status = usePwaStatus();
  return <section className={`pwa-status${status.offline ? " offline" : ""}${status.updateAvailable ? " has-update" : ""}`} aria-live="polite">
    <div className="pwa-status-line">
      <strong>{PWA_VERSION_LABEL}</strong>
      <span className="pwa-connection"><span aria-hidden="true">●</span> {status.offline ? "Hors connexion" : "En ligne"}</span>
      {status.standalone && <span className="pwa-standalone">Fenêtre autonome</span>}
    </div>
    <div className="pwa-status-actions">
      {status.updateAvailable && <><span className="pwa-update-message">Une mise à jour est disponible.</span><button type="button" className="pwa-update-button" onClick={() => applyPwaUpdate()}>Mettre à jour</button></>}
      {status.canInstall && <button type="button" className="pwa-install-button" onClick={() => void installPwa()}>Installer l’application</button>}
      <a href={window.location.href} target="_blank" rel="noreferrer">Ouvrir la version Web</a>
    </div>
  </section>;
}

function Header({ onMenu, onHome, menuLabel = "⚙ Réglages" }: { onMenu: () => void; onHome?: () => void; menuLabel?: string }) {
  return <><aside className="app-sidebar" aria-label="Navigation principale">
    <div className="sidebar-brand"><span className="brand-dot">✦</span><span>Tournois <b>EPS</b></span></div>
    <nav className="sidebar-nav">
      {onHome && <button type="button" onClick={onHome}>⌂ Accueil</button>}
      <button type="button" onClick={onMenu}>{menuLabel}</button>
    </nav>
    <div className="sidebar-theme"><ThemeSelector /></div>
    <p className="sidebar-note">Sports individuels · données locales</p>
  </aside><header className="topbar"><div className="brand"><span className="brand-dot">✦</span><span>Tournois <b>EPS</b></span></div><nav><ThemeSelector compact /><button className="menu-button" onClick={onMenu}>{menuLabel}</button></nav></header><PwaStatusPanel /></>;
}

function ModeCard({ mode, title, text }: { mode: TournamentMode; title: string; text: string }) {
  return <div className={`mode-card ${mode}`}><span>{mode === "atp" ? "↗" : mode === "poule" ? "◫" : "⇄"}</span><div><strong>Mode {title}</strong><small>{text}</small></div></div>;
}

function ClassScreen({ poolControl, classItem, tournaments, view, studentText, setStudentText, addStudents, updateClass, onBack, onOpenSetup, onOpenUsage, onSettings, onOpenTournament, mode, setMode, sport, setSport, tournamentName, setTournamentName, createTournament }: { poolControl?: React.ReactNode; classItem: SchoolClass; tournaments: Tournament[]; view: "usage" | "setup"; studentText: string; setStudentText: (value: string) => void; addStudents: () => void; updateClass: (item: SchoolClass) => void; onBack: () => void; onOpenSetup: () => void; onOpenUsage: () => void; onSettings: () => void; onOpenTournament: (id: string) => void; mode: TournamentMode; setMode: (mode: TournamentMode) => void; sport: Sport; setSport: (sport: Sport) => void; tournamentName: string; setTournamentName: (value: string) => void; createTournament: () => void }) {
  const [tab, setTab] = useState<"overview" | "students" | "attendance">(view === "setup" ? "students" : "overview");
  useEffect(() => { setTab(view === "setup" ? "students" : "overview"); }, [view]);
  const activeStudents = classItem.students.filter((student) => student.active !== false);
  const presentCount = activeStudents.filter((student) => student.status === "present").length;
  const performance = getClassPerformance({ ...classItem, students: activeStudents });
  const toggleStatus = (student: Student, status: StudentStatus) => updateClass({ ...classItem, students: classItem.students.map((item) => item.id === student.id ? { ...item, status } : item) });
  const tabs = view === "setup" ? ([['students', 'Élèves'], ['attendance', 'Appel du jour']] as const) : ([['overview', 'Tournois'], ['attendance', 'Appel du jour']] as const);
  return <main className="app-shell"><Header onMenu={onSettings} />{poolControl}<div className="subbar"><button className="back" onClick={onBack}>{view === "setup" ? "← Réglages" : "← Accueil"}</button><span>{classItem.name}</span><span className="subbar-stat">{presentCount}/{activeStudents.length} présents</span><button className="secondary subbar-action" onClick={view === "setup" ? onOpenUsage : onOpenSetup}>{view === "setup" ? "Voir les séances" : "Réglages de la classe"}</button></div><section className="page-heading"><div><p className="eyebrow">{view === "setup" ? "MISE EN PLACE" : "USAGE DE LA CLASSE"}</p><h1>{classItem.name}</h1><p>{view === "setup" ? "Préparez l’effectif et la protection de la classe avant la séance." : "Faites l’appel, ouvrez une séance et suivez les tournois de la classe."}</p></div></section><div className="tabs">{tabs.map(([value, label]) => <button className={tab === value ? "active" : ""} key={value} onClick={() => setTab(value)}>{label}</button>)}</div>
    {tab === "overview" && <><div className="grid content-grid"><section className="panel"><div className="section-title"><div><p className="eyebrow">NOUVEAU</p><h2>Lancer un tournoi</h2></div></div><input className="wide-input" value={tournamentName} onChange={(event) => setTournamentName(event.target.value)} placeholder="Nom de la séance (facultatif)" /><label className="sport-picker">Activité<select value={sport} onChange={(event) => setSport(event.target.value as Sport)}><option value="badminton">Badminton</option><option value="tennis-table">Tennis de table</option><option value="autre">Autre activité</option></select></label><div className="mode-selector">{([["classic", "Classique", "Championnat toutes rondes"], ["atp", "ATP", "Défis et classement"], ["poule", "Poules", "Terrains et groupes"]] as const).map(([value, label, desc]) => <button className={mode === value ? "selected" : ""} key={value} onClick={() => setMode(value)}><b>{label}</b><small>{desc}</small></button>)}</div><button className="primary full" onClick={createTournament}>Créer le tournoi</button></section><section className="panel"><div className="section-title"><div><p className="eyebrow">HISTORIQUE</p><h2>Mes tournois</h2></div><span className="count-pill">{tournaments.length}</span></div>{!tournaments.length && <div className="empty"><span>Les séances créées apparaîtront ici.</span></div>}{tournaments.map((tournament) => <button className="tournament-row" key={tournament.id} onClick={() => onOpenTournament(tournament.id)}><span className={`mode-badge ${tournament.mode}`}>{tournament.mode.toUpperCase()}</span><span><strong>{tournament.name}</strong><small>{tournament.matches.length} match(s) · {new Date(tournament.createdAt).toLocaleDateString("fr-FR")}</small></span><span className="arrow">›</span></button>)}</section></div><ClassInsights performance={performance} /></>}
    {tab === "students" && <section className="panel single-panel"><div className="section-title"><div><p className="eyebrow">EFFECTIF</p><h2>Élèves</h2></div><span className="count-pill">{activeStudents.length}</span></div><div className="add-students"><textarea value={studentText} onChange={(event) => setStudentText(event.target.value)} placeholder="Collez une liste : un élève par ligne" /><button className="primary" onClick={addStudents}>Ajouter</button></div><StudentTable students={activeStudents} updateClass={updateClass} classItem={classItem} /><SecurityPanel classItem={classItem} updateClass={updateClass} /></section>}
    {tab === "attendance" && <section className="panel single-panel"><div className="section-title"><div><p className="eyebrow">PRÉSENCES</p><h2>Appel du jour</h2></div><span className="count-pill">{presentCount} présents</span></div><p className="muted">Les absents et non-pratiquants sont exclus des nouveaux tirages de poules.</p><div className="attendance-list">{activeStudents.map((student) => <div className="attendance-row" key={student.id}><span className="student-avatar">{student.name.slice(0, 1)}</span><strong>{student.name}</strong><div className="attendance-actions"><button className={student.status === "present" ? "chosen present" : ""} onClick={() => toggleStatus(student, "present")}>Présent</button><button className={student.status === "absent" ? "chosen absent" : ""} onClick={() => toggleStatus(student, "absent")}>Absent</button><button className={student.status === "non-pratiquant" ? "chosen neutral" : ""} onClick={() => toggleStatus(student, "non-pratiquant")}>N.P.</button></div></div>)}</div></section>}
  </main>;
}

function SecurityPanel({ classItem, updateClass }: { classItem: SchoolClass; updateClass: (item: SchoolClass) => void }) {
  const [pin, setPin] = useState(classItem.exitPin || "");
  return <section className="security-panel"><div><p className="eyebrow">PROTECTION</p><strong>Mode élève sécurisé</strong><small>Un code PIN protège le retour aux réglages professeur.</small></div><div className="security-form"><input value={pin} onChange={(event) => setPin(event.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" placeholder="PIN à 4–6 chiffres" /><button className="secondary" onClick={() => updateClass({ ...classItem, exitPin: pin || undefined })}>Enregistrer</button></div></section>;
}

function StudentTable({ students, classItem, updateClass }: { students: Student[]; classItem: SchoolClass; updateClass: (item: SchoolClass) => void }) {
  return <div className="student-list">{students.map((student) => <div className="student-row" key={student.id}><span className="student-avatar">{student.name.slice(0, 1)}</span><input value={student.name} onChange={(event) => updateClass(editActiveMembership(classItem, student.id, {name:event.target.value}))} /><select className="compact-select" value={student.gender || ""} aria-label={`Genre de ${student.name}`} onChange={(event) => updateClass(editActiveMembership(classItem, student.id, {gender:event.target.value as Student["gender"]}))}><option value="">—</option><option value="F">F</option><option value="G">G</option></select><label className="level-input">Niv.<input type="number" min="1" max="5" value={student.level} onChange={(event) => updateClass(editActiveMembership(classItem, student.id, {level:Math.min(5, Math.max(1, Number(event.target.value) || 1))}))} /></label><span className="level">{student.points} pt</span><button className="icon-button" title="Retirer de l’effectif (historique conservé)" onClick={() => { if(window.confirm("Retirer cet élève de l’effectif actif, sans supprimer son historique ?")) updateClass(editActiveMembership(classItem, student.id, {active:false})); }}>×</button></div>)}{!students.length && <div className="empty"><span>Ajoutez les élèves pour commencer.</span></div>}</div>;
}

function ClassInsights({ performance }: { performance: ReturnType<typeof getClassPerformance> }) {
  const totalMatches = performance.reduce((total, student) => total + student.matches, 0) / 2;
  const totalRefereed = performance.reduce((total, student) => total + student.refereed, 0);
  return <section className="panel insights-panel"><div className="section-title"><div><p className="eyebrow">BILAN PÉDAGOGIQUE</p><h2>Statistiques de classe</h2></div><span className="count-pill">{Math.round(totalMatches)} matchs</span></div><div className="insight-cards"><div><strong>{performance.filter((student) => student.wins > 0).length}</strong><small>élève(s) victorieux</small></div><div><strong>{totalRefereed}</strong><small>arbitrage(s)</small></div><div><strong>{performance.reduce((total, student) => total + student.badges.length, 0)}</strong><small>badge(s) obtenus</small></div></div><div className="insight-list">{performance.slice(0, 5).map((student) => <div key={student.id}><span className="student-avatar">{student.name.slice(0, 1)}</span><strong>{student.name}</strong><small>{student.winRate}% de victoires · {student.badges.slice(0, 2).join(" · ") || "Pas encore de badge"}</small><b>{student.points} pts</b></div>)}</div></section>;
}

function TournamentSettings({ tournament, updateTournament }: { tournament: Tournament; updateTournament: (item: Tournament) => void }) {
  const updateNumber = (field: "pointsWin" | "pointsLoss" | "maxRankDiff" | "courtCount" | "groupSize" | "targetScore", value: string, minimum: number) => {
    const parsed = Number(value);
    if(tournament.poolFile||tournament.manualATP)return;
    if (Number.isFinite(parsed)) updateTournament({ ...tournament, [field]: Math.max(minimum, Math.floor(parsed)) });
  };
  return <fieldset disabled={!!(tournament.poolFile||tournament.manualATP)} className="tournament-settings"><div className="settings-title"><strong>Paramètres de séance</strong><small>{tournament.poolFile||tournament.manualATP?'Rencontre partagée : règles conservées.':'Modifiables selon le niveau et le matériel disponible.'}</small></div><label>Victoire<input type="number" min="0" value={tournament.pointsWin} onChange={(event) => updateNumber("pointsWin", event.target.value, 0)} /></label><label>Défaite<input type="number" min="0" value={tournament.pointsLoss} onChange={(event) => updateNumber("pointsLoss", event.target.value, 0)} /></label><label>Écart ATP<input type="number" min="0" value={tournament.maxRankDiff} onChange={(event) => updateNumber("maxRankDiff", event.target.value, 0)} /></label><label>Terrains<input type="number" min="1" value={tournament.courtCount} onChange={(event) => updateNumber("courtCount", event.target.value, 1)} /></label><label>Taille poule<input type="number" min="2" value={tournament.groupSize} onChange={(event) => updateNumber("groupSize", event.target.value, 2)} /></label><label>Format<select value={tournament.matchFormat} onChange={(event) => { const nextFormat = event.target.value as Tournament["matchFormat"]; updateTournament({ ...tournament, matchFormat: nextFormat, targetScore: nextFormat === "flash" ? 11 : 21 }); }}><option value="normal">Normal</option><option value="flash">Flash</option></select></label><label>Score cible<input type="number" min="1" value={getTargetScore(tournament.matchFormat, tournament.targetScore)} onChange={(event) => updateNumber("targetScore", event.target.value, 1)} /></label></fieldset>;
}

function TournamentScreen({ poolControl, classItem, tournament, allTournaments, updateClass, updateTournament, onBack, onSettings, notify, lanRole, joinUrl }: { poolControl?: React.ReactNode; classItem: SchoolClass; tournament: Tournament; allTournaments: Tournament[]; updateClass: (item: SchoolClass) => void; updateTournament: (item: Tournament) => void; onBack: () => void; onSettings: () => void; notify: (text: string) => void; lanRole: LanRole; joinUrl: string }) {
  const [playerAId, setPlayerAId] = useState("");
  const [playerBId, setPlayerBId] = useState("");
  const [refereeId, setRefereeId] = useState("");
  const [scoreA, setScoreA] = useState("21");
  const [scoreB, setScoreB] = useState("15");
  const [studentMode, setStudentMode] = useState(false);
  const [editingMatchId, setEditingMatchId] = useState<string>();
  const activeStudents = sessionPresent(classItem,tournament);
  const previousMatchForEdit=editingMatchId?tournament.matches.find(m=>m.id===editingMatchId):undefined;
  const playerAOptions = previousMatchForEdit ? correctionOptions(classItem.students,previousMatchForEdit.playerAId) : activeStudents;
  const playerBOptions = previousMatchForEdit ? correctionOptions(classItem.students,previousMatchForEdit.playerBId) : activeStudents;
  const refereeOptions = previousMatchForEdit ? correctionOptions(classItem.students,previousMatchForEdit.refereeId) : activeStudents;
  const ranking = useMemo(() => [...classItem.students].sort((a, b) => b.points - a.points || b.wins - a.wins || a.name.localeCompare(b.name)), [classItem.students]);
  const activeRanking = ranking.filter(student=>activeStudents.some(s=>s.id===student.id));
  const rankingPosition = useMemo(() => new Map(activeRanking.map((student, index) => [student.id, index])), [activeRanking]);
  const fixtures = useMemo(() => { if (tournament.mode !== "classic") return []; const done = new Set(tournament.matches.flatMap((match) => [`${match.playerAId}:${match.playerBId}`, `${match.playerBId}:${match.playerAId}`])); return activeStudents.flatMap((a, i) => activeStudents.slice(i + 1).filter((b) => !done.has(`${a.id}:${b.id}`)).map((b) => [a, b] as const)); }, [activeStudents, tournament]);
  const groups = useMemo(() => tournament.mode !== "poule" ? [] : tournament.poolFile ? Object.entries(tournament.poolFile.log.at(-1)!.payload.pools).sort(([a],[b])=>Number(a.slice(1))-Number(b.slice(1))).map(([,pool])=>pool.order.flatMap(id=>classItem.students.filter(s=>s.id===tournament.poolFile!.links[id]))) : splitIntoGroups(activeStudents, tournament.groupSize), [activeStudents, tournament,classItem.students]);
  const poolRanks=useMemo(()=>{const pool=tournament.poolFile;if(!pool)return new Map<string,number>();const reverse=new Map(Object.entries(pool.links).map(([remote,local])=>[local,remote]));return new Map(Object.values(poolResults(pool.log,tournament.matches.map(m=>({id:m.id,a:reverse.get(m.playerAId),b:reverse.get(m.playerBId),x:m.scoreA,y:m.scoreB})))).map(r=>[pool.links[r.studentId],r.rank]));},[tournament]);
  const atpSuggestions = useMemo(() => {
    if (tournament.mode !== "atp" || !playerAId) return [];
    const played = new Set(tournament.matches.flatMap((match) => [`${match.playerAId}:${match.playerBId}`, `${match.playerBId}:${match.playerAId}`]));
    const playerRank = rankingPosition.get(playerAId);
    if (playerRank === undefined) return [];
    return activeRanking.filter((student) => student.id !== playerAId && Math.abs((rankingPosition.get(student.id) ?? playerRank) - playerRank) <= tournament.maxRankDiff && !played.has(`${playerAId}:${student.id}`)).slice(0, 5);
  }, [activeRanking, playerAId, rankingPosition, tournament]);

  const terminalPool=!!tournament.poolFile&&tournament.poolFile.log.at(-1)?.payload.status!=='draft'||!!tournament.manualATP&&tournament.manualATP.at(-1)?.payload.status!=='draft';
  const recordMatch = () => {
    if(terminalPool){notify('Rencontre fermee ou retiree du partage : scores conserves');return;}
    const a = classItem.students.find((student) => student.id === playerAId);
    const b = classItem.students.find((student) => student.id === playerBId);
    const sa = Number(scoreA); const sb = Number(scoreB);
    if (!a || !b || !isValidMatchResult({ playerAId: a.id, playerBId: b.id, scoreA: sa, scoreB: sb })) { notify("Sélectionnez deux joueurs et un score gagnant"); return; }
    if (!membershipPairAllowed(a,b,previousMatchForEdit) || (!editingMatchId && (!activeStudents.some(s=>s.id===a.id)||!activeStudents.some(s=>s.id===b.id)))) { notify("Participant hors effectif de cette rencontre"); return; }
    const selectedReferee=refereeId?classItem.students.find(s=>s.id===refereeId):undefined;
    if(refereeId&&(!selectedReferee||(selectedReferee.active===false&&previousMatchForEdit?.refereeId!==refereeId)||
      (!editingMatchId&&!activeStudents.some(s=>s.id===selectedReferee.id))||refereeId===a.id||refereeId===b.id)){notify("Arbitre incompatible");return;}
    // An unchanged historical pairing must not be rejudged using today's
    // ranking, which can differ following transfers or completed matches.
    const unchangedPair=previousMatchForEdit?.playerAId===a.id&&previousMatchForEdit?.playerBId===b.id;
    if (tournament.mode === "atp" && !unchangedPair) {
      const rankA = rankingPosition.get(a.id); const rankB = rankingPosition.get(b.id);
      if (!isAtpMatchAllowed(rankA, rankB, tournament.maxRankDiff)) { notify(`En ATP, l’écart maximum est de ${tournament.maxRankDiff} place(s)`); return; }
    }
    const previousMatch = editingMatchId ? tournament.matches.find((item) => item.id === editingMatchId) : undefined;
    if(tournament.manualATP && (!previousMatch || previousMatch.playerAId!==a.id || previousMatch.playerBId!==b.id || (previousMatch.refereeId||"")!==refereeId || (previousMatch.scoreA>previousMatch.scoreB)!==(sa>sb) || !Number.isInteger(sa)||!Number.isInteger(sb)||sa>9999||sb>9999)){notify("ATP partagé : conserver joueurs, arbitre et vainqueur");return;}
    if (tournament.poolFile && (!previousMatch || previousMatch.playerAId !== a.id || previousMatch.playerBId !== b.id || refereeId || sa>9999 || sb>9999 || !Number.isInteger(sa) || !Number.isInteger(sb))) { notify("Poule liée : corriger uniquement les scores"); return; }
    const match: Match = { ...(previousMatch || {}), id: previousMatch?.id || uid("match"), tournamentId: tournament.id, playerAId: a.id, playerBId: b.id, scoreA: sa, scoreB: sb, refereeId: refereeId || undefined, playedAt: previousMatch?.playedAt || new Date().toISOString(), court: previousMatch?.court ?? (tournament.mode === "poule" ? getPouleCourt(tournament.matches.length, tournament.courtCount) : undefined) };
    const nextTournament = previousMatch ? replaceTournamentMatch(tournament, match) : { ...tournament, matches: [...tournament.matches, match] };
    if (!nextTournament) { notify("Ce match n'existe plus dans la séance"); return; }
    const nextTournaments = allTournaments.map((item) => item.id === tournament.id ? nextTournament : item);
    updateClass(recalculateClassStats(classItem, nextTournaments)); updateTournament(nextTournament);
    if (lanRole === "client" && joinUrl) {
      const action: LanAction = { id: editingMatchId ? uid("update") : match.id, type: editingMatchId ? "update-match" : "record-match", payload: { classId: classItem.id, tournamentId: tournament.id, match } };
      sendLanAction(joinUrl, action).catch(() => { queueLanAction(joinUrl, action); notify("Match enregistré localement, en attente du maître"); });
    }
    setPlayerAId(""); setPlayerBId(""); setRefereeId(""); setEditingMatchId(undefined); notify(lanRole === "client" ? (editingMatchId ? "Correction envoyée à la tablette maître" : "Match envoyé à la tablette maître") : (editingMatchId ? "Match corrigé et classement mis à jour" : "Match enregistré et classement mis à jour"));
  };
  const editMatch = (match: Match) => {
    if(terminalPool){notify('Rencontre fermee ou retiree du partage : scores conserves');return;}
    setEditingMatchId(match.id); setPlayerAId(match.playerAId); setPlayerBId(match.playerBId); setRefereeId(match.refereeId || ""); setScoreA(String(match.scoreA)); setScoreB(String(match.scoreB));
  };
  const cancelEdit = () => { setEditingMatchId(undefined); setPlayerAId(""); setPlayerBId(""); setRefereeId(""); };
  const deleteMatch = (matchId: string) => {
    if(studentMode){notify("Annulation réservée au professeur");return;}
    if(tournament.poolFile || tournament.manualATP){ notify("Match lié à une rencontre partagée"); return; }
    if (!window.confirm("Annuler ce match et recalculer le classement ?")) return;
    const nextTournament = cancelTournamentMatch(tournament,matchId);
    const nextTournaments = allTournaments.map((item) => item.id === tournament.id ? nextTournament : item);
    updateClass(recalculateClassStats(classItem, nextTournaments)); updateTournament(nextTournament); if (editingMatchId === matchId) cancelEdit();
    if (lanRole === "client" && joinUrl) {
      const action: LanAction = { id: `delete-${matchId}`, type: "delete-match", payload: { classId: classItem.id, tournamentId: tournament.id, matchId,deletedAt:nextTournament.deletedMatches?.find(x=>x.match.id===matchId)?.deletedAt } };
      sendLanAction(joinUrl, action).catch(() => { queueLanAction(joinUrl, action); notify("Annulation en attente du maître"); });
    }
    notify("Match annulé et classement recalculé");
  };
  const studentName = (id: string) => classItem.students.find((student) => student.id === id)?.name || "—";
  const exitStudentMode = () => {
    const expectedPin = classItem.exitPin;
    if (!expectedPin || window.prompt("Code PIN professeur") === expectedPin) setStudentMode(false);
  };
  return <main className="app-shell">{!studentMode && <Header onMenu={onSettings} />}{!studentMode && poolControl}{!studentMode&&lanRole==="standalone"&&<details className="panel" aria-label="Appel de cette séance"><summary>Appel de cette séance</summary><p>Les présences de cette séance sont indépendantes de l’appel du jour. Corrigez seulement les valeurs connues. Une présence non renseignée n’est pas transmise. {tournament.sessionAttendance===undefined?'Ancienne séance sans appel enregistré : l’appel du jour est seulement indicatif pour l’organisation. Renseignez les présences historiques connues.':'L’organisation utilise l’appel enregistré pour cette séance.'}</p>{classItem.students.filter(s=>s.active!==false||tournament.sessionAttendance?.some(a=>a.studentId===s.id)||tournament.matches.some(m=>[m.playerAId,m.playerBId,m.refereeId].includes(s.id))).map(s=><label key={s.id}>{s.name} <select aria-label={"Présence séance "+s.name} value={tournament.sessionAttendance?.find(a=>a.studentId===s.id)?.status??""} onChange={e=>{const value=e.target.value as StudentStatus;if(value&&window.confirm("Enregistrer cette présence pour la séance "+tournament.name+" uniquement ?"))updateTournament(setSessionAttendance(tournament,s.id,value));}}><option value="" disabled>Non renseignée</option><option value="present">Présent</option><option value="absent">Absent</option><option value="non-pratiquant">Non-pratiquant</option></select></label>)}</details>}<div className="subbar"><button className="back" onClick={studentMode ? exitStudentMode : onBack}>{studentMode ? "🔒 Quitter le mode élève" : `← ${classItem.name}`}</button><span>{tournament.name}</span><span className={`mode-badge ${tournament.mode}`}>{tournament.mode.toUpperCase()}</span></div><section className="page-heading tournament-heading"><div><p className="eyebrow">{tournament.mode === "atp" ? "DÉFIS & CLASSEMENT" : tournament.mode === "poule" ? "TERRAINS & POULES" : "CHAMPIONNAT"}</p><h1>{tournament.name}</h1><p>{tournament.matches.length} match(s) enregistré(s) · {tournament.sport === "tennis-table" ? "Tennis de table" : tournament.sport === "autre" ? "Autre activité" : "Badminton"} · score cible {getTargetScore(tournament.matchFormat, tournament.targetScore)}</p></div><div className="heading-actions">{!studentMode && <button className="secondary" onClick={() => setStudentMode(true)}>Mode élève</button>}<button className="secondary" onClick={() => window.print()}>Imprimer / PDF</button></div></section><div className="grid tournament-grid"><section className="panel"><div className="section-title"><div><p className="eyebrow">SAISIE RAPIDE</p><h2>{editingMatchId ? "Corriger un match" : "Enregistrer un match"}</h2></div></div><div className="match-form"><select value={playerAId} onChange={(event) => setPlayerAId(event.target.value)}><option value="">Joueur A</option>{playerAOptions.map((student) => <option value={student.id} key={student.id}>{student.name}</option>)}</select>{tournament.mode === "atp" && <div className="atp-suggestions">{atpSuggestions.length ? <><small>Adversaires compatibles avec l’écart configuré :</small><div>{atpSuggestions.map((student) => <button className="suggestion" key={student.id} onClick={() => setPlayerBId(student.id)}>{student.name}</button>)}</div></> : <small>{playerAId ? "Aucun adversaire non joué dans l’écart configuré." : "Choisissez Joueur A pour voir les défis compatibles."}</small>}</div>}<span className="versus">VS</span><select value={playerBId} onChange={(event) => setPlayerBId(event.target.value)}><option value="">Joueur B</option>{playerBOptions.map((student) => <option value={student.id} key={student.id}>{student.name}</option>)}</select><div className="scores"><input type="number" min="0" value={scoreA} onChange={(event) => setScoreA(event.target.value)} /><b>—</b><input type="number" min="0" value={scoreB} onChange={(event) => setScoreB(event.target.value)} /></div><select value={refereeId} onChange={(event) => setRefereeId(event.target.value)}><option value="">Arbitre (facultatif)</option>{refereeOptions.filter((student) => student.id !== playerAId && student.id !== playerBId).map((student) => <option value={student.id} key={student.id}>{student.name}</option>)}</select><div className="match-form-actions"><button className="primary full" disabled={terminalPool} onClick={recordMatch}>{editingMatchId ? "Enregistrer la correction" : "Valider le match"}</button>{editingMatchId && <button className="secondary full" onClick={cancelEdit}>Annuler la correction</button>}</div></div><div className="match-history"><h3>Historique de la séance</h3>{!studentMode&&!terminalPool&&tournament.matches.length > 0 && <button className="link-button" onClick={() => deleteMatch(tournament.matches[tournament.matches.length - 1].id)}>Annuler le dernier match</button>}{!tournament.matches.length && <p className="muted">Aucun match enregistré.</p>}{[...tournament.matches].reverse().map((match) => <div className="history-row" key={match.id}><span>{studentName(match.playerAId)} <b>{match.scoreA}–{match.scoreB}</b> {studentName(match.playerBId)}</span><div className="history-actions">{!studentMode && !terminalPool && <button className="link-button" onClick={() => editMatch(match)}>Modifier</button>}<small>{new Date(match.playedAt).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}</small></div></div>)}</div></section><section className="panel"><div className="section-title"><div><p className="eyebrow">CLASSEMENT EN DIRECT</p><h2>Classement</h2></div></div><div className="ranking-list">{activeRanking.map((student, index) => <div className="ranking-row" key={student.id}><span className={`rank ${index < 3 ? "podium" : ""}`}>{student.name.slice(0, 1)}</span><span className="rank-name"><strong>{student.name}</strong><small>{student.wins} V · {student.losses} D · {student.refereed} arb.</small></span><b className="points">{student.points} <small>pts</small></b></div>)}</div></section></div>{!studentMode && <section className="panel planning-panel"><div className="section-title"><div><p className="eyebrow">ORGANISATION</p><h2>{tournament.mode === "poule" ? "Répartition des poules" : tournament.mode === "classic" ? "Matchs à venir" : "Règles ATP"}</h2></div></div><TournamentSettings tournament={tournament} updateTournament={updateTournament} />{tournament.mode === "poule" && <div className="group-grid">{groups.map((group, index) => <div className="group-card" key={index}><strong>Terrain {(index % tournament.courtCount) + 1} · Poule {Math.floor(index / tournament.courtCount) + 1}</strong>{group.map((student) => <span key={student.id}>{student.name}{poolRanks.has(student.id)?` · rang séance ${poolRanks.get(student.id)}`:''}</span>)} </div>)}{!groups.length && <p className="muted">Ajoutez des élèves présents pour générer les poules.</p>}</div>}{tournament.mode === "classic" && <div className="fixture-grid">{fixtures.slice(0, 12).map(([a, b]) => <span key={`${a.id}-${b.id}`}>{a.name} <b>vs</b> {b.name}</span>)}{!fixtures.length && <p className="muted">Tous les matchs disponibles sont joués.</p>}</div>}{tournament.mode === "atp" && <div className="rules-strip"><span>Victoire <b>+{tournament.pointsWin} pts</b></span><span>Défaite <b>+{tournament.pointsLoss} pt</b></span><span>Écart max <b>{tournament.maxRankDiff} places</b></span></div>}</section>}</main>;
}

export default App;
