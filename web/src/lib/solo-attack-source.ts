/** Match explicit role headings only. “Against a Defender” identifies the target. */
function defenderOnly(condition: string) {
  const heading = condition.replace(/^(?:signature(?:\s+ability)?|dupe|awakened)\s*[,;:–—-]\s*/i, "");
  const defender = heading.match(/^(?:as\s+(?:(?:a|the)\s+)?defender|(?:when(?:ever)?|while)\s+defending|defender(?=[\s-]+only\b|:|$))\b/i);
  if (!defender) return false;
  const rest = heading.slice(defender[0].length).trimStart();
  return !/^(?:and(?:\/or)?|or|\/|&|\+)\s*(?:(?:as|when|while)\s+)?(?:(?:an?|the)\s+)?attack(?:er|ing)\b/i.test(rest);
}

// Older sources can name a required synergy even without a partner binding.
export function isSoloAttackSource(condition: string) {
  return !/\bsynerg(?:y|ies)\b/i.test(condition) && !defenderOnly(condition);
}
