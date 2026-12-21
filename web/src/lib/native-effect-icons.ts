/**
 * Exact native artwork only. Reproduce from ability_display_debug.json
 * (SHA-256 4850dc25e7cbee3a4076385385f179bf7642533467fa625a943505a1296421b0).
 * Group displays by resolved.buff_name after trimming and removing only game
 * color tags. Keep exact missing effect names with one distinct nonempty
 * type_code (BCGStatModifierAppearance.IconTexture, field 9). Match that
 * character in the verified Marvel-Icons-Font manifests, preferring node
 * v3, then original node, then synergy SVGs. Never infer from an alias.
 */
export const nativeEffectGlyphs = [
  ["%", "/node-modifiers/v3/icons/120e7de57c5deaece40a83a153da5d62d69b7636db404b93dfc5a4b702cf23f0.svg", ["SMASH"]],
  [")", "/node-modifiers/v3/icons/80af86b53af018bd980e7ba3c83de65148c2fd533eb75d9f0a63b2f96ccf094b.svg", ["Scrap Metal"]],
  ["*", "/icons/synergies/u2a-382ef68a7721.svg", ["Analysis Complete", "Glaive Charges"]],
  [",", "/icons/synergies/u2c-e9b6e0c1e1ab.svg", ["Magnetized"]],
  ["/", "/node-modifiers/v3/icons/59766720fa87fd838650e0eadea399473a181fe64d86af5a700d6be95d1409bb.svg", ["Illusion Gas", "Reflective Matrix"]],
  ["9", "/node-modifiers/v3/icons/0eccfdf33020ca548f168edd2483f390223938f3caf1c4b558663620da33f5df.svg", ["Focus", "Killer Instinct"]],
  [":", "/node-modifiers/v3/icons/4acdb5972fc867afa0bbda1ff9a72a1ac3b2b010ccbe973aeb0fa26988748258.svg", ["Dark Dimension", "Reflection Gas", "Reverberation"]],
  ["<", "/node-modifiers/icons/ebd297b98de2ada4206e2e41a0a6508d1d174dc89ce4a687910b99e317c8179b.svg", ["Instability"]],
  ["@", "/node-modifiers/v3/icons/bba8744617fea47a4e719f6cd86110fb5be577eda96c80a694254239651d828b.svg", ["Rune of Cyttorak"]],
  ["G", "/node-modifiers/v3/icons/edfe9781cd3b30069ad6039af1817ac2c3d9de2042fd9ab553623104f01c0c1d.svg", ["Curse of Blood", "Hydration"]],
  ["K", "/node-modifiers/icons/261d334a32765a6b8efe24b051ea30e68f62a24800b322ca184c0d442191fa65.svg", ["Berserk Rage", "Buff Acceleration", "Buff Deceleration", "Limbo", "Pause"]],
  ["L", "/icons/synergies/u4c-a917b2eb46cd.svg", ["Demon Stance"]],
  ["O", "/node-modifiers/v3/icons/90bdd3a48e4c35ebf5f11ef94a9e94171e036e6b27b33b5e8c0c591ac77b68a4.svg", ["Amp Charges", "Critical Shock"]],
  ["P", "/node-modifiers/v3/icons/39f1d78083b6f2990c5dd907e9b1b071bf461158ef9a02adcc4893b84fafc563.svg", ["Analysis Charge"]],
  ["R", "/node-modifiers/v3/icons/37c8bea94f9417365e4cf461f1ed9179d57c3cc2f98449a6cfef100a90115ce3.svg", ["Kinetic Potential", "Sync-Shield"]],
  ["S", "/node-modifiers/icons/0ab3897949db529c3e8f0475ee701e75cf789b5bc3b0ea9258188a92f9da3535.svg", ["Meltdown", "Mode Mixer"]],
  ["T", "/node-modifiers/v3/icons/54491084f06eb7cb0f4d5493131638f794182ea0dc9a68bdf16b924e518fea6e.svg", ["Feedback"]],
  ["V", "/node-modifiers/v3/icons/0846885476a37045db7919093546acbc2eb992c874933add46b01b00d255d067.svg", ["Gauntlet Overcharge"]],
  ["X", "/node-modifiers/v3/icons/47188a284bcbde8d61ca2d3e4709111cc3c6aa6adcdbc27e411b5f4bccc0b17f.svg", ["Damage Reduction", "Force Field"]],
  ["[", "/node-modifiers/v3/icons/20f8365f292d23bcd5a5cfd49da6a7c37f484d993c433b1c0393c4c4007435bc.svg", ["Dark Sting", "Dormant Power Stings"]],
  ["\\", "/icons/synergies/u5c-78fd1d6c120f.svg", ["Chemical Gas", "Cosmic Charge", "Eradicate Protocol", "Gamma Power", "Nuclear Core", "Persistent Gamma Radiation"]],
  ["]", "/node-modifiers/v3/icons/950bcc1e340a240f3066d96f39f1f79ebba11d906c536e11f88533f21d5f6287.svg", ["Encroaching Power Detonation", "Payback", "Soul Bond"]],
  ["^", "/node-modifiers/v3/icons/a7a4ea6c14f553f100e0d97d8fc7959e7e7346e9f700d8410cbfb0cc85a1db86.svg", ["Enraged"]],
  ["_", "/node-modifiers/v3/icons/87cb5cd3f2a7f9af9d8cf6f210a95e563c0963662b590246c7221f4857c75f90.svg", ["Tactical Advantage Charge"]],
  ["a", "/node-modifiers/icons/3f46e2ebb3c0fad791d7e1948f4ba43bbded61853fd664e692a072886a6795ff.svg", ["Auto-Repair", "Guard Stance", "Organic Steel", "Shield System", "Toxic Armor"]],
  ["b", "/node-modifiers/icons/2349c9afa7eec0e2e077391afacca5bc3214db87d428eba30a69feae85f7a439.svg", ["Shrapnel Bleed"]],
  ["d", "/node-modifiers/v3/icons/ffa15f4a120bfaaa3260ff87d01e8cc786b63deb32d1ce4ea2b7d60d0c0341f0.svg", ["Blessing of the Astral Form", "Decoy", "Phase Charge", "Spider-Camo"]],
  ["e", "/node-modifiers/v3/icons/d1fe274244a300894304738a0b91ae0ef8882626e50572e0742858ba5ab6ac87.svg", ["Momentum", "Special Evade", "Spider-Sense", "Terminal Velocity"]],
  ["g", "/node-modifiers/v3/icons/34f250eadaa39aabd3a075cf9313d92c9b61cebec1a3111018b0ef64d164b225.svg", ["Philosopher's Mix"]],
  ["m", "/node-modifiers/icons/4998954789e54d5d8f5ae1fcbe2f633750654846c58a56454ff6fbb7e91bfbc5.svg", ["Negative Zone", "Sapped Charge"]],
  ["n", "/node-modifiers/v3/icons/323c32ae68dcbf7d89d32b66cd69109e56baea460169fce0a37473d789aa5fdb.svg", ["Energy Damage", "Steady Release", "Virtue of Valtorr"]],
  ["p", "/node-modifiers/v3/icons/27fc6e46efce30a50c3995518024b22dd350e63f65498a11ba27fc58f51b8920.svg", ["Neurotoxin", "Vial of Might"]],
  ["r", "/node-modifiers/v3/icons/aebebd916c94be0d92e2ec5be4976bb9b1fa623eb00c5b3c2bb548c65cd342d4.svg", ["Absorption of Watoomb", "Damage Regeneration", "Rune of Raggadorr"]],
  ["s", "/node-modifiers/v3/icons/a9ea8bd82fa8fa5f25b876cc56dfa01d624edd4a72de5d0f2e56bd2551b6b13d.svg", ["Wraith Stance"]],
  ["u", "/node-modifiers/icons/f8cbcbee6445a8f21eab0f79d5bd18ec3e3fcc505aa9956f80522f6b5a497d04.svg", ["Bastion of Balthakk"]],
  ["x", "/node-modifiers/icons/a33887703bfe3a85ec8dd7f057e70489393f1ccad0fed58bf2abee5a131a39b5.svg", ["Genesis"]],
  ["y", "/node-modifiers/v3/icons/c7be441124b167d930940d1155f87aaf0bf867c569303e1da49db0cc85010c03.svg", ["Combo Detonation Charges"]],
  ["z", "/node-modifiers/v3/icons/82002fbea810d0da38c68d6c3d49e91b45511c9e69443bd733ee7187bdf09809.svg", ["Anti-Life Field"]],
  ["{", "/icons/synergies/u7b-12f3455ddeca.svg", ["Iron Wall Mode"]],
  ["|", "/node-modifiers/v3/icons/18cdebc111dd929c33540f1b45034967aeb49042630e4395378f004380e10010.svg", ["Energy Charge", "Speed Burst"]],
] as const;

const byName = new Map<string, string>();
for (const [, src, names] of nativeEffectGlyphs) {
  for (const name of names) byName.set(name, src);
}

export function exactEffectIcon(name: string, recordedUrl?: string) {
  return recordedUrl ?? byName.get(name);
}
