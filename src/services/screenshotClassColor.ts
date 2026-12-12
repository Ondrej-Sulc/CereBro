const classHues = [["SKILL", 0], ["MUTANT", 52], ["SCIENCE", 100], ["COSMIC", 192], ["TECH", 218], ["MYSTIC", 294]] as const;

export function hue(r: number, g: number, b: number) {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), delta = max - min;
  if (delta < 30 || max < 90) return null;
  return ((max === r ? (g - b) / delta : max === g ? 2 + (b - r) / delta : 4 + (r - g) / delta) * 60 + 360) % 360;
}

/** Ignore muted pixels from the surrounding rating plate. */
export function classFromPixel(r: number, g: number, b: number) {
  if (Math.max(r, g, b) - Math.min(r, g, b) < 100) return null;
  const value = hue(r, g, b);
  if (value === null) return null;
  let closest: typeof classHues[number][0] | null = null;
  let distance = 20;
  for (const [name, ref] of classHues) {
    const diff = Math.abs(value - ref);
    const d = Math.min(diff, 360 - diff);
    if (d < distance) {
      closest = name;
      distance = d;
    }
  }
  return closest;
}
