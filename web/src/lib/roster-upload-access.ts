// Both checkout and processing must agree before an uploader pays to update another profile.
export function canUploadRosterFor(
  actor: { id: string; isBotAdmin: boolean; isOfficer: boolean; allianceId: string | null },
  target: { id: string; allianceId: string | null },
) {
  return actor.id === target.id || actor.isBotAdmin ||
    (actor.isOfficer && actor.allianceId !== null && actor.allianceId === target.allianceId);
}
