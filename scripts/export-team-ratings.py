"""Join a CereBro catalog snapshot to the matching game tiers and unfiltered PI modifiers."""
import argparse
import hashlib
import json
from pathlib import Path
import sys

parser = argparse.ArgumentParser(description=__doc__)
for name in ("tools", "bcg", "schema", "synergies", "catalog", "out"):
    parser.add_argument("--" + name, type=Path, required=True)
args = parser.parse_args()
sys.path.insert(0, str(args.tools))
from mcoc_protobuf import Decoder, fields
from parse_bcg import parse_hero_tiers


def read(path):
    return json.loads(path.read_bytes())


source = args.bcg.read_bytes()
digest = hashlib.sha256(source).hexdigest()
raw = read(args.synergies)
if raw["metadata"]["sourceSha256"] != digest:
    raise ValueError("Synergies and tier definitions come from different game versions")
db = read(args.catalog)
tiers = parse_hero_tiers(source)
playable = {c["id"]: c for c in db["champions"] if c["isPlayable"] and c["gameId"]}
listed = {c["gameId"] + "_t" + str(n) for c in playable.values() for n in (6, 7)
          if str(n) in c["obtainable"]}
# Preserve existing playable tiers with recorded stats, including builds outside today's offer pool.
stats = {}
for row in db["stats"]:
    c = playable.get(row["championId"])
    tier = row["tierId"]
    if not c or row["rarity"] not in (6, 7) or tier != c["gameId"] + "_t" + str(row["rarity"]):
        continue
    ranks = stats.setdefault(tier, {})
    if row["healthRating"] and row["attackRating"]:
        ranks[row["rank"]] = [row["healthRating"], row["attackRating"], row["level"]]
pool = listed | stats.keys()
if not pool or pool - tiers.keys():
    raise ValueError(f"Check playable tier identities: {sorted(pool - tiers.keys())}")

enabled = [r for r in raw["synergies"] if r["enabled"]]
keys = {k for r in enabled for k in r["hero_rating_stat_mod_modifiers"]}
decoder = Decoder(read(args.schema))
modifiers = {}
for tag, _, payload, _ in fields(source):
    if tag != 1:
        continue
    key = next(v.decode() for n, w, v, _ in fields(payload) if n == 1 and w == 2)
    if key in keys:
        modifiers[key] = decoder.message(payload, "BCGStatModifier", key)
if modifiers.keys() != keys:
    raise ValueError(f"Missing modifiers: {keys - modifiers.keys()}")

rules = []
for r in enabled:
    if r["required_hero_groups"]:
        raise ValueError("Review grouped synergy " + r["id"])
    owners = sorted(set(r["bonus_heroes"]) & pool)
    partners = sorted(set(r["required_heroes"]) & pool)
    if not owners or not partners:
        continue
    parts = [[[], round(r["hero_rating_hp_modifier"], 6), round(r["hero_rating_attack_modifier"], 6)]]
    for key in r["hero_rating_stat_mod_modifiers"]:
        mod = modifiers[key]
        hp, atk = (round(mod.get("HeroRating" + f, 0), 6) for f in ("HP", "Attack"))
        if hp or atk:
            parts.append([mod.get("Auth") or [], hp, atk])
    if any(hp or atk for _, hp, atk in parts):
        rules.append(dict(id=r["id"], name=r["name"].title(), owners=owners, partners=partners,
                          targets=r["target_tags"] or [], parts=parts, unique=r["unique"]))
used = {tag for r in rules for tag in r["targets"]}
used.update(tag for r in rules for tags, _, _ in r["parts"] for tag in tags)
heroes = {t: dict(stats=stats.get(t, {}), tags=sorted(set(tiers[t]["tags"]) & used)) for t in sorted(pool)}
args.out.write_text(json.dumps(dict(sourceHash=digest, heroes=heroes, rules=rules)), encoding="utf8")
print(len(listed), "listed tiers,", len(heroes), "total tiers,", len(rules), "PI rules")
