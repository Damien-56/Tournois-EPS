import { afterEach, expect, it, vi } from "vitest";
import { importStore, loadStore, recoverStore, saveStore, STORAGE_KEY } from "./src/storage";
import type { TournamentStore } from "./src/domain/types";

const date = "2026-01-01T12:00:00Z";
const fixture = (): TournamentStore => ({
  version: 1, selectedClassId: "c",
  classes: [{ id: "c", name: "Classe fictive", createdAt: date,
    students: ["a", "b", "r"].map(id => ({ id, name: id, status: "present", level: 3,
      points: 0, matches: 0, wins: 0, losses: 0, refereed: 0 })) }],
  tournaments: [{ id: "t", classId: "c", name: "Test", mode: "poule", createdAt: date,
    pointsWin: 3, pointsLoss: 1, maxRankDiff: 3, courtCount: 1, groupSize: 4, matchFormat: "normal",
    matches: [{ id: "m", tournamentId: "t", playerAId: "a", playerBId: "b", refereeId: "r",
      scoreA: 11, scoreB: 8, playedAt: date }] }]
});
const file = (value: unknown) => new File([JSON.stringify(value)], "fictif.json");
const corrupted = '{"version":1,"classes":[';
function storage(value: string, refused = false) {
  const data = new Map([[STORAGE_KEY, value]]);
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, raw: string) => {
      if (refused && key === STORAGE_KEY) throw new DOMException("Quota", "QuotaExceededError");
      data.set(key, raw);
    }
  });
  return data;
}
afterEach(() => vi.unstubAllGlobals());

it("rejette les entités vides et références cassées avant toute écriture", async () => {
  const before = JSON.stringify(fixture());
  const data = storage(before);
  await expect(importStore(file({version:1, classes:[{}], tournaments:[{}]}))).rejects.toThrow();
  for (const change of [
    (s: TournamentStore) => s.classes.push(s.classes[0]),
    (s: TournamentStore) => s.tournaments[0].classId = "absente",
    (s: TournamentStore) => s.tournaments[0].matches[0].tournamentId = "autre",
    (s: TournamentStore) => s.classes[0].students.pop(),
    (s: TournamentStore) => s.tournaments[0].matches[0].playerAId = "absent"
  ]) {
    const bad = fixture();
    change(bad);
    await expect(importStore(file(bad))).rejects.toThrow();
  }
  expect([...data.values()]).toEqual([before]);
});

it("interdit la réécriture à vide puis conserve le brut lors de la récupération explicite", async () => {
  const data = storage(corrupted);
  expect(loadStore).toThrow();
  expect(() => saveStore({version:1, classes:[], tournaments:[]})).toThrow();
  expect([...data.values()]).toEqual([corrupted]);
  const next = await importStore(file(fixture()));
  recoverStore(corrupted, next);
  expect([...data.values()]).toContain(corrupted);
  expect(loadStore()).toEqual(fixture());
});

it("préserve la source en cas de quota ou de modification depuis la lecture", () => {
  const data = storage(corrupted, true);
  expect(() => recoverStore(corrupted, fixture())).toThrow();
  expect(data.get(STORAGE_KEY)).toBe(corrupted);
  data.set(STORAGE_KEY, "autre");
  expect(() => recoverStore(corrupted, fixture())).toThrow();
  expect(data.get(STORAGE_KEY)).toBe("autre");
});

it("conserve le match, l’arbitre et les identifiants au rechargement", async () => {
  storage('{"version":1,"classes":[],"tournaments":[]}');
  saveStore(await importStore(file(fixture())));
  expect(loadStore()).toEqual(fixture());
});
