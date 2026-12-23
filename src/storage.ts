import type { TournamentStore } from "./domain/types";

export const STORAGE_KEY = "tournois-eps.local.v1";

const emptyStore = (): TournamentStore => ({ version: 1, classes: [], tournaments: [] });

function check(condition: unknown, field: string): asserts condition {
  if (!condition) throw new Error("Sauvegarde Tournois EPS invalide (" + field + ").");
}

function uniqueIds(items: { id: string }[], field: string) {
  check(Array.isArray(items), field);
  const ids = new Set<string>();
  for (const item of items) {
    check(typeof item?.id === "string" && item.id.trim() && !ids.has(item.id), field);
    ids.add(item.id);
  }
  return ids;
}

const date = (s: string) => typeof s === "string" && Number.isFinite(Date.parse(s));

function validate(store: TournamentStore) {
  check(store?.version === 1, "version");
  const classes = uniqueIds(store.classes, "classes");
  check(store.selectedClassId === undefined || classes.has(store.selectedClassId), "classe sélectionnée");
  const rosters = new Map<string, Set<string>>();
  for (const group of store.classes) {
    check(typeof group.name === "string" && date(group.createdAt), "classe");
    rosters.set(group.id, uniqueIds(group.students, "élèves"));
    for (const student of group.students) {
      check(typeof student.name === "string" && ["present", "absent", "non-pratiquant"].includes(student.status) &&
        [student.level, student.points, student.matches, student.wins, student.losses, student.refereed].every(Number.isFinite), "élève");
    }
  }
  uniqueIds(store.tournaments, "tournois");
  for (const t of store.tournaments) {
    const players = rosters.get(t.classId);
    check(players, "classe du tournoi");
    check(typeof t.name === "string" && date(t.createdAt) && ["classic", "atp", "poule"].includes(t.mode) &&
      ["normal", "flash"].includes(t.matchFormat) && [t.pointsWin, t.pointsLoss, t.maxRankDiff, t.courtCount, t.groupSize].every(Number.isFinite),
      "paramètres du tournoi");
    uniqueIds(t.matches, "matchs");
    for (const match of t.matches) {
      check(match.tournamentId === t.id && players.has(match.playerAId) && players.has(match.playerBId) &&
        match.playerAId !== match.playerBId && (match.refereeId === undefined || players.has(match.refereeId)), "participants du match");
      check(date(match.playedAt) && [match.scoreA, match.scoreB].every(n => Number.isFinite(n) && n >= 0), "résultat");
    }
  }
  return store;
}

function parse(raw: string): TournamentStore {
  let parsed: TournamentStore;
  try { parsed = JSON.parse(raw); }
  catch { throw new Error("Sauvegarde Tournois EPS invalide (JSON illisible)."); }
  return validate(parsed);
}

export function loadStore(): TournamentStore {
  const raw = localStorage.getItem(STORAGE_KEY);
  return raw === null ? emptyStore() : parse(raw);
}

function write(store: TournamentStore) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(validate(store))); }
  catch (error) {
    if (error instanceof DOMException) throw new Error("Écriture refusée. Vérifiez le stockage local.");
    throw error;
  }
}

export function saveStore(store: TournamentStore) {
  loadStore(); // Never overwrite unreadable bytes, even from an already open tab.
  write(store);
}

export function recoverStore(original: string, next: TournamentStore) {
  validate(next);
  check(localStorage.getItem(STORAGE_KEY) === original, "stockage modifié, rechargez la page");
  const key = STORAGE_KEY + ".before-recovery." + Date.now();
  check(localStorage.getItem(key) === null, "copie de récupération déjà présente");
  localStorage.setItem(key, original);
  check(localStorage.getItem(key) === original, "copie de récupération");
  write(next);
}

export function exportStore(store: TournamentStore) {
  downloadRaw(JSON.stringify(store, null, 2));
}

export function downloadRaw(raw: string) {
  const blob = new Blob([raw], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `tournois-eps-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  URL.revokeObjectURL(url);
}

export async function importStore(file: File): Promise<TournamentStore> {
  return parse(await file.text());
}
