import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest
from build_crystal_history import build_history, snapshot


def previous():
    return {"source": {"observedAt": "2026-11-03T09:10:42+00:00", "gachaSha256": "a"*64},
            "crystals": [{"id": "old", "name": "Old", "group": "events", "set": "all", "categoryIds": ["heroes"]}],
            "pools": [{"id": "heroes", "heroTierIds": ["hulk_t7"], "heroCosmeticRewards": []}]}


def current():
    return {"source": {"observedAt": "2026-11-05T14:05:24+00:00", "gachaSha256": "b"*64},
            "crystals": [{"id": "old", "name": "Old", "sourceGroup": "events", "sourceSet": "all", "categoryIds": ["heroes"]}, {"id": "new", "name": "New", "sourceGroup": "events", "sourceSet": "all", "categoryIds": ["heroes"]}],
            "categories": [{"id": "heroes", "rewards": [{"type": "hero", "data": "hulk_t7", "quantity": 1}, {"type": "inv", "data": "token", "quantity": 10}]}]}


class CrystalHistoryTests(unittest.TestCase):
    def test_tracks_added_definitions_without_treating_newly_exported_fields_as_old_changes(self):
        history = build_history(previous(), current())
        self.assertEqual(history["transitions"][0]["addedSourceIds"], ["new"])
        self.assertEqual(history["transitions"][0]["changed"], [])
        self.assertNotIn("releasedAt", str(history))

    def test_detects_changes_only_in_the_shared_name_identity_and_direct_reward_projection(self):
        now = current(); now["categories"][0]["rewards"].append({"type": "hcos", "data": "gwenom_t7|first_edition", "quantity": 1})
        history = build_history(previous(), now)
        change = history["transitions"][0]["changed"][0]
        self.assertEqual(change["sourceId"], "old")
        self.assertEqual(change["fields"], ["directChampionRewards"])
        self.assertNotEqual(change["previousProjectionSha256"], change["projectionSha256"])

    def test_display_annotations_do_not_create_history_and_reannotation_can_extend_existing_chain(self):
        now = current(); history = build_history(previous(), now)
        annotated = current(); annotated["categories"][0]["rewards"][0].update({"displayName": "Hulk", "gameId": "hulk", "rarity": 7})
        self.assertEqual(snapshot(now)[0]["projectionSha256"], snapshot(annotated)[0]["projectionSha256"])
        later = current(); later["source"] = {"observedAt": "2026-11-06T12:00:00+00:00", "gachaSha256": "c"*64}
        result = build_history(annotated, later, history)
        self.assertEqual(result["observations"][1], history["observations"][1])
        self.assertEqual(result["transitions"][-1]["changed"], [])

    def test_appending_preserves_the_original_baseline_and_rejects_a_different_chain(self):
        now = current(); history = build_history(previous(), now)
        later = current(); later["source"] = {"observedAt": "2026-11-06T12:00:00+00:00", "gachaSha256": "c"*64}
        result = build_history(now, later, history)
        self.assertEqual(result["baselineSourceIds"], ["old"])
        self.assertEqual(len(result["observations"]), 3)
        self.assertEqual(result["transitions"][0]["addedSourceIds"], ["new"])
        wrong = current(); wrong["crystals"][0]["name"] = "Changed elsewhere"
        with self.assertRaisesRegex(ValueError, "history chain"): build_history(wrong, later, history)

    def test_rejects_unknown_category_references_and_backwards_observations(self):
        now = current(); now["crystals"][0]["categoryIds"] = ["missing"]
        with self.assertRaisesRegex(ValueError, "Unknown category"): build_history(previous(), now)
        now = current(); now["source"]["observedAt"] = "2026-11-01T00:00:00+00:00"
        with self.assertRaisesRegex(ValueError, "later"): build_history(previous(), now)


class CatalogProvenanceCheckoutTests(unittest.TestCase):
    def test_byte_hashes_survive_lf_and_windows_checkouts(self):
        root = Path(__file__).resolve().parent.parent
        byte_bound_files = [
            "game-crystals/catalog.json", "game-crystals/artwork.json",
            "game-crystal-openings/catalog.json", "game-reward-artwork/palette.json",
            "game-reward-artwork/manifest.json", "game-selectable-rewards/catalog.json",
        ]
        source_dir = root / "src/data"
        input_hashes = {
            name: hashlib.sha256((source_dir / name).read_bytes()).hexdigest()
            for name in byte_bound_files
        }
        with tempfile.TemporaryDirectory() as directory:
            repository = Path(directory) / "repository"
            repository.mkdir()
            shutil.copyfile(root / ".gitattributes", repository / ".gitattributes")
            for name in [*byte_bound_files, "game-crystal-history/history.json"]:
                destination = repository / "src/data" / name
                destination.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(source_dir / name, destination)

            def git(*args):
                subprocess.run(["git", "-c", "core.safecrlf=false", *args], cwd=repository,
                               check=True, capture_output=True)

            git("init", "--quiet")
            git("add", ".")
            for autocrlf in ["false", "true"]:
                with self.subTest(autocrlf=autocrlf):
                    checkout = Path(directory) / autocrlf
                    git("-c", f"core.autocrlf={autocrlf}", "checkout-index", "--all",
                        f"--prefix={checkout.as_posix()}/")
                    data = checkout / "src/data"
                    for name, expected in input_hashes.items():
                        payload = (data / name).read_bytes()
                        self.assertFalse(b"\r\n" in payload, name)
                        self.assertEqual(hashlib.sha256(payload).hexdigest(), expected, name)

                    history = json.loads((data / "game-crystal-history/history.json").read_bytes())
                    observations = history["observations"]
                    openings_file = "game-crystal-openings/catalog.json"
                    openings = json.loads((data / openings_file).read_bytes())
                    latest, _ = snapshot(openings, input_hashes[openings_file])
                    self.assertEqual(observations[-1], latest)

                    for name in ["game-crystals/catalog.json", "game-crystals/artwork.json"]:
                        current_source = json.loads((data / name).read_bytes())["source"]
                        self.assertEqual(current_source["gachaSha256"], latest["gachaSha256"], name)

                    artwork = json.loads((data / "game-reward-artwork/manifest.json").read_bytes())["source"]
                    selectors = json.loads((data / "game-selectable-rewards/catalog.json").read_bytes())["source"]
                    # These sidecars retain their original opening observation across refreshes.
                    self.assertTrue(any(
                        row["inputSha256"] == artwork["openingCatalogSha256"]
                        and row["gachaSha256"] == artwork["gachaSha256"]
                        and row["observedAt"] == artwork["observedAt"]
                        for row in observations
                    ))
                    self.assertIn(selectors["openingCatalogSha256"], {row["inputSha256"] for row in observations})
                    self.assertEqual(input_hashes["game-reward-artwork/palette.json"], artwork["colorDictionary"]["paletteSha256"])
                    self.assertEqual(input_hashes["game-selectable-rewards/catalog.json"], artwork["selectableRewards"]["catalogSha256"])


if __name__ == "__main__": unittest.main()
