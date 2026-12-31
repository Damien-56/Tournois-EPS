// Projection from the isolated codex/table-tennis-recipe-v1 working tree. Poules only.
function id(value) {
  return typeof value === "string" && value.trim().length > 0;
}
function natural(value) {
  return Number.isSafeInteger(value) && Number(value) >= 0;
}
function clone(value) {
  return structuredClone(value);
}

function readScore(value) {
  return Array.isArray(value) && value.length === 2 && value.every((score) => Number.isSafeInteger(score) && Number(score) >= 0) ? [Number(value[0]), Number(value[1])] : void 0;
}
export function projectTableTennisMeetingToModel(envelope, existingTournament) {
  if (envelope.resource !== "individual-tournament") throw new Error("Une projection de mod\xE8le exige une rencontre individual-tournament.");
  const payload = envelope.payload;
  const existingMatches = new Map(existingTournament?.matches.map((match) => [match.id, match]) ?? []);
  const matches = [];
  for (const [matchId, details] of Object.entries(payload.matches)) {
    const studentIds = Array.isArray(details.studentIds) ? details.studentIds : [];
    const score = readScore(details.score);
    if (!id(studentIds[0]) || !id(studentIds[1]) || !score) continue;
    const previous = existingMatches.get(matchId);
    matches.push({
      id: matchId,
      tournamentId: payload.eventId,
      playerAId: String(studentIds[0]),
      playerBId: String(studentIds[1]),
      scoreA: score[0],
      scoreB: score[1],
      refereeId: id(details.refereeId) ? details.refereeId : previous?.refereeId,
      playedAt: id(details.playedAt) ? details.playedAt : previous?.playedAt ?? envelope.createdAt,
      round: natural(details.round) ? details.round : previous?.round,
      court: natural(details.court) ? details.court : previous?.court
    });
  }
  const local = existingTournament ?? {
    id: payload.eventId,
    classId: payload.context.classId ?? "",
    name: `Tennis de table \xB7 ${payload.format}`,
    sport: "tennis-table",
    mode: "poule",
    createdAt: envelope.createdAt,
    pointsWin: 3,
    pointsLoss: 1,
    maxRankDiff: 3,
    courtCount: 1,
    groupSize: 4,
    matchFormat: "normal",
    targetScore: 11,
    matches: []
  };
  const knownFields = /* @__PURE__ */ new Set(["profile", "activityId", "eventId", "parentOperation", "creator", "format", "context", "status", "coverage", "players", "matches", "results", "rules", "authorId"]);
  return { tournament: { ...local, id: payload.eventId, classId: payload.context.classId ?? local.classId, mode: "poule", sport: "tennis-table", matches }, preservedPayload: clone(payload), unsupportedFields: Object.keys(payload).filter((field) => !knownFields.has(field)) };
}

