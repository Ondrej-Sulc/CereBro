import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { readMasteryScreenshot } from "./screenshot";

// Independent simplified glyphs. No player's account or screenshot is in the fixtures.
const paths: Record<number, string> = {
  0: "M3 0H6Q9 0 9 3V9Q9 12 6 12H3Q0 12 0 9V3Q0 0 3 0 M1 10L8 2",
  1: "M2 3L5 0V12",
  2: "M0 3Q0 0 2 0H7Q9 0 9 2V4Q9 6 6 6L2 7Q0 7 0 9V12H9",
  3: "M0 3Q0 0 2 0H7Q9 0 9 2V4L7 6H4M7 6L9 8V10Q9 12 7 12H2Q0 12 0 9",
  4: "M7 12V0H6L0 8V9H9",
  5: "M9 0H0V5Q1 4 3 4H7Q9 4 9 6V10Q9 12 7 12H2Q0 12 0 9",
  6: "M9 2Q9 0 6 0H3Q0 0 0 3V9Q0 11.5 3 11.5H7Q9 11.5 9 9V7Q9 5 7 5H2Q0 5 0 6",
  7: "M0 0H9V1L3 12",
  8: "M3 0H6Q9 0 9 3T6 6H3Q0 6 0 3T3 0M3 6H6Q9 6 9 9T6 12H3Q0 12 0 9T3 6",
  9: "M0 10Q0 12 2 12H7Q9 12 9 10V2Q9 0 7 0H2Q0 0 0 2V5L2 6H8",
};

function label(x: number, y: number, rank: number, cap: number) {
  return `<g transform="translate(${x},${y - 6})" stroke="${rank === cap ? "#44cc44" : rank ? "#efdc57" : "#828282"}" stroke-width="1.6" fill="none">
    <path transform="translate(-16 0)" d="${paths[rank]}"/>
    <path d="M-5 13L3 -1"/>
    <path transform="translate(7 0)" d="${paths[cap]}"/>
  </g>`;
}

function screenshot(tabs: number[], labels: string, width = 1600, height = 720) {
  const svg = `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
    <rect width="100%" height="100%" fill="#101321"/>
    ${tabs.map(x => `<rect x="${x - 125}" y="92" width="250" height="51" fill="#2879ad"/>`).join("")}
    ${labels}
  </svg>`;
  return sharp(Buffer.from(svg));
}

function tabLabel(left: number, digits: string) {
  const width = 9 + digits.length * 13;
  return `<g transform="translate(${left},111)" stroke="white" stroke-width="1.6" fill="none">
    <path d="M3 0Q0 0 0 3V13Q0 16 3 16"/>
    ${[...digits].map((n, i) => n === "?" ? "" :
      `<path transform="translate(${6 + i * 13} 0) scale(1.1)" d="${paths[Number(n)]}"/>`).join("")}
    <path transform="translate(${width} 0)" d="M-3 0Q0 0 0 3V13Q0 16 -3 16"/>
  </g>`;
}

function setupRow(selected: number[], pitch: number) {
  // The gold corner indicates an active loadout, which can differ from the selected tab.
  return [1, 2, 3].map(n => {
    const r = (pitch - 14) / 2;
    return `<g transform="translate(${110 + pitch * (n - 1)},568)">
      <rect x="${-r}" y="${-r}" width="${r * 2}" height="${r * 2}" fill="${selected.includes(n) ? "#2d7ab0" : "#404040"}"/>
      ${n === 1 ? `<path transform="translate(${-r},${-r})" d="M0 0H19L0 19Z" fill="#fc0"/>` : ""}
      <path transform="translate(-5 -6)" d="${paths[n]}" stroke="white" fill="none" stroke-width="1.5"/>
    </g>`;
  }).join("");
}

function defenseBox(mark = "") {
  return `<g transform="translate(1176,568)">
    <rect x="-28" y="-30" width="374" height="60" fill="#040406"/>
    <rect x="-20" y="-20" width="40" height="40" fill="#161a1d" stroke="#525252"/>
    ${mark}
    <path d="M29 9L35 -9L41 9M31 3H39M43 -9L47 9L52 -7L57 9L61 -9" fill="none" stroke="white" stroke-width="2"/>
  </g>`;
}

describe("mastery screenshot recognition", () => {
  const ranks = label(319, 390, 1, 9) + label(573, 343, 3, 3);
  it.each([
    { tree: "Offense", tab: 531, first: "strength", y: 390, cap: 9 },
    { tree: "Defense", tab: 800, first: "vitality", y: 414, cap: 9 },
    { tree: "Proficiencies", tab: 1069, first: "parry", y: 438, cap: 3 },
  ])("aligns $tree with extra artwork below the controls", async ({ tree, tab, first, y, cap }) => {
    const tick = '<path d="M-13 0L-4 10L14 -11" stroke="#38d138" stroke-width="5" fill="none"/>';
    const image = await screenshot([tab], tabLabel(tab + 28, "2") +
      label(319, y, 1, cap) + label(445, y, 1, cap === 3 ? 5 : 9) + setupRow([1], 56) + defenseBox(tick))
      .resize(1956, 880, { fit: "fill" }).extend({ bottom: 43, background: "#20162e" }).png().toBuffer();
    expect(await readMasteryScreenshot(image)).toMatchObject({
      tree, ranks: { [first]: 1 }, tabPoints: 2, slot: 1, isDefense: true,
    });
  });

  it.each([
    [2048, 1536], [2160, 1440], [1920, 1200], [2560, 1080],
  ])("recognizes the same UI centered on a %i x %i canvas", async (width, height) => {
    const png = await screenshot([531], ranks + tabLabel(559, "4") + setupRow([2], 56) + defenseBox())
      .resize({ width, height, fit: "contain", background: "#20162e" }).png().toBuffer();
    expect(await readMasteryScreenshot(png)).toEqual({
      tree: "Offense", ranks: { strength: 1, pierce: 3 }, tabPoints: 4, slot: 2, isDefense: false,
    });
  });

  it.each([0, 90])("finds the controls below a tree shifted down %i px on a 4:3 display", async shift => {
    const image = await screenshot([600], tabLabel(628, "16") +
      label(119, 414 + shift, 8, 9) + label(245, 414 + shift, 6, 9) + label(372, 506 + shift, 2, 4) +
      `<g transform="translate(0 180)">${setupRow([3], 56)}</g>` +
      `<g transform="translate(-400 180)">${defenseBox()}</g>`, 1200, 900)
      .resize(2048).png().toBuffer();
    expect(await readMasteryScreenshot(image)).toEqual({
      tree: "Defense", ranks: { vitality: 8, "greater-vitality": 6, "block-proficiency": 2 },
      tabPoints: 16, slot: 3, isDefense: false,
    });
  });

  it.each([0.89, 1.11])("measures a tree at %f times the tab scale, without setup buttons", async scale => {
    const labels = label(319, 414, 1, 9) + label(445, 414, 1, 9) + label(572, 506, 4, 4) +
      label(698, 506, 1, 4) + label(572, 320, 3, 3) + label(698, 320, 3, 3);
    const image = await screenshot([800], tabLabel(828, "13") +
      `<g transform="translate(760 515) scale(${scale}) translate(-800 -360)">${labels}</g>`, 1600, 1200)
      .png().toBuffer();
    expect(await readMasteryScreenshot(image)).toEqual({
      tree: "Defense", tabPoints: 13, ranks: {
        vitality: 1, "greater-vitality": 1, "block-proficiency": 4, "perfect-block": 1, salve: 3, recovery: 3,
      },
    });
  });

  it("rejects competing active tabs even with extra vertical room", async () => {
    const image = await screenshot([531, 800], ranks).extend({ bottom: 480 }).png().toBuffer();
    expect(await readMasteryScreenshot(image)).toBeNull();
  });

  it.each([0, 84])("reads Proficiencies with %i px cropped from the right", async right => {
    const labels = label(319, 438, 3, 3) + label(445, 438, 5, 5) +
      label(571, 343, 3, 3) + label(571, 529, 1, 3);
    const image = await screenshot([1069], tabLabel(1135, "12") + labels + setupRow([3], 56) + defenseBox())
      .extract({ left: 0, top: 0, width: 1600 - right, height: 720 }).jpeg().toBuffer();
    expect(await readMasteryScreenshot(image)).toEqual({
      tree: "Proficiencies", tabPoints: 12, slot: 3, isDefense: false,
      ranks: { parry: 3, limber: 5, stupefy: 3, dexterity: 1 },
    });
  });

  it("rejects a blue strip midway between possible tabs even with valid ranks", async () => {
    const image = await screenshot([935], ranks).png().toBuffer();
    expect(await readMasteryScreenshot(image)).toBeNull();
  });

  it.each([0, 7, 8, 16, 21, 22, 32, 45, 59])("reads the displayed %i independently of rank sums", async points => {
    const png = await screenshot([531], ranks + tabLabel(559, String(points)) + tabLabel(828, "12"))
      .png().toBuffer();
    expect(await readMasteryScreenshot(png)).toMatchObject({
      tree: "Offense", ranks: { strength: 1, pierce: 3 }, tabPoints: points,
    });
  });

  it.each([18, 19])("reads a compressed tab total of %i even at a subpixel offset", async points => {
    const image = await screenshot([531], ranks + tabLabel(559.75, String(points))).jpeg().toBuffer();
    expect(await readMasteryScreenshot(image)).toMatchObject({ tabPoints: points });
  });

  it.each(["?2", "2?", "02", "99", "123"])("omits an uncertain or invalid count (%s)", async digits => {
    const png = await screenshot([531], ranks + tabLabel(559, digits)).png().toBuffer();
    expect(await readMasteryScreenshot(png)).toEqual({ tree: "Offense", ranks: { strength: 1, pierce: 3 } });
  });

  it.each([1, 2, 3])("reads blue setup %i and an explicitly empty defense box", async slot => {
    const png = await screenshot([531], ranks + setupRow([slot], slot === 2 ? 56 : 66) + defenseBox())
      .resize(2000, 896, { fit: "fill" }).png().toBuffer();
    expect(await readMasteryScreenshot(png)).toMatchObject({ slot, isDefense: false });
  });

  it.each(["white", "#38d138"])("recognizes a %s defense check even when the slot is ambiguous", async color => {
    const tick = `<path d="M-13 0L-4 10L14 -11" stroke="${color}" stroke-width="5" fill="none"/>`;
    const jpeg = await screenshot([531], ranks + setupRow([1, 3], 56) + defenseBox(tick)).jpeg().toBuffer();
    expect(await readMasteryScreenshot(jpeg)).toEqual({
      tree: "Offense", ranks: { strength: 1, pierce: 3 }, isDefense: true,
    });
  });

  it("omits a missing checkbox or an unreadable mark without losing the setup", async () => {
    for (const box of ["", defenseBox('<circle r="8" fill="white"/>'),
      defenseBox('<path d="M-12 -12L12 12M-12 12L12 -12" stroke="white" stroke-width="4"/>')]) {
      const png = await screenshot([531], ranks + setupRow([3], 56) + box).png().toBuffer();
      expect(await readMasteryScreenshot(png)).toEqual({
        tree: "Offense", ranks: { strength: 1, pierce: 3 }, slot: 3,
      });
    }
  });

  it("reads uncropped Offense fractions and explicit zero, leaving absent nodes unknown", async () => {
    const png = await screenshot([531], label(319, 390, 1, 9) + label(573, 343, 3, 3) +
      label(698, 529, 0, 4) + label(825, 297, 2, 5)).png().toBuffer();
    expect(await readMasteryScreenshot(png)).toEqual({
      tree: "Offense", ranks: { strength: 1, pierce: 3, "extended-fury": 0, precision: 2 },
    });
  });
  it.each([0, 0.25, 0.5, 0.75])("distinguishes 6 from 8 with a %f pixel offset", async offset => {
    const png = await screenshot([800], label(319 + offset, 414, 8, 9) + label(445 + offset, 414, 6, 9))
      .resize(2000, 896, { fit: "fill" }).png().toBuffer();
    expect(await readMasteryScreenshot(png)).toEqual({
      tree: "Defense", ranks: { vitality: 8, "greater-vitality": 6 },
    });
  });
  it("recognizes Defense at a different resolution with compression", async () => {
    const jpeg = await screenshot([800], tabLabel(828, "21") + label(319, 414, 1, 9) + label(572, 506, 4, 4))
      .resize(2400).jpeg({ quality: 80 }).toBuffer();
    expect(await readMasteryScreenshot(jpeg)).toEqual({
      tree: "Defense", ranks: { vitality: 1, "block-proficiency": 4 }, tabPoints: 21,
    });
  });
  it("reads Proficiencies with small offsets", async () => {
    const webp = await screenshot([1069], tabLabel(1135, "8") + label(313, 438, 3, 3) + label(440, 438, 1, 5))
      .webp().toBuffer();
    expect(await readMasteryScreenshot(webp)).toEqual({
      tree: "Proficiencies", ranks: { parry: 3, limber: 1 }, tabPoints: 8,
    });
  });
  it.each([
    { tree: "Offense", tab: 531, labels: label(259, 390, 1, 9) + label(385, 390, 1, 9) +
      label(1019, 297, 3, 3) + label(1271, 343, 0, 3),
      ranks: { strength: 1, "greater-strength": 1, "glass-cannon": 3, "double-edge": 0 } },
    { tree: "Defense", tab: 800, labels: label(259, 414, 1, 9) + label(511, 506, 4, 4) +
      label(637, 506, 4, 4) + label(1145, 367, 3, 3),
      ranks: { vitality: 1, "block-proficiency": 4, "perfect-block": 4, inequity: 3 } },
    { tree: "Proficiencies", tab: 1069, labels: label(259, 438, 3, 3) + label(385, 438, 1, 5) +
      label(511, 343, 3, 3) + label(511, 529, 1, 3),
      ranks: { parry: 3, limber: 1, stupefy: 3, dexterity: 1 } },
  ])("aligns a left-shifted $tree tree independently of the centered tabs", async ({ tree, tab, labels, ranks }) => {
    const png = await screenshot([tab], labels).resize(2000, 896, { fit: "fill" }).png().toBuffer();
    expect(await readMasteryScreenshot(png)).toEqual({ tree, ranks });
  });

  it("does not combine labels from different horizontal alignments", async () => {
    const png = await screenshot([531], label(259, 390, 1, 9) + label(611, 343, 3, 3)).png().toBuffer();
    expect(await readMasteryScreenshot(png)).toBeNull();
  });

  it("does not shift the grid when two sets of badges disagree", async () => {
    const labels = label(259, 390, 1, 9) + label(385, 390, 1, 9) +
      label(858, 297, 5, 5) + label(1111, 297, 3, 3);
    expect(await readMasteryScreenshot(await screenshot([531], labels).png().toBuffer())).toBeNull();
  });

  it("rejects ambiguous tabs, a single label, and an unrelated portrait image", async () => {
    const labels = label(319, 390, 1, 9) + label(573, 343, 3, 3);
    for (const scene of [screenshot([], labels), screenshot([531, 800], labels),
      screenshot([531], label(319, 390, 1, 9)), screenshot([531], labels).rotate(90)]) {
      expect(await readMasteryScreenshot(await scene.png().toBuffer())).toBeNull();
    }
  });
});
