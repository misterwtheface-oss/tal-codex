"""build_data.py — Talisman Codex data build (DAT-1, D-006).

Reads the `_tal_extract` tables and writes `data/data.json` for the app. It only trims, joins and renames: every game
rule lives in the extract (deck merge rule: `_tal_extract/code/procedural/10_decks_and_draws.md` § 1), every number
keeps its evidence (`ev`). Nothing from `_tal_extract/code` ships (P2). Deterministic: sorted keys, no timestamps.

    python tools/build_data.py
"""
import glob
import json
import pathlib
import re
import sys

APP = pathlib.Path(__file__).resolve().parent.parent
EXT = APP.parent / "_tal_extract" / "data"
OUT = APP / "data" / "data.json"
OUT_CHARS = APP / "data" / "characters.json"
DOSSIERS = APP / "content" / "dossiers"
sys.path.insert(0, str(APP.parent / "tools" / "app"))

# Expansion display names: from characters.json `expansion` where a character carries it; the two without a
# character (Nether Realm, Deep Realms) are named from their deck files.
NAME_FALLBACK = {"netherrealm": "The Nether Realm", "deeprealms": "The Deep Realms"}

# Sections met on a board space (GameState::GetDeckFromBoardPosition, 10_decks_and_draws.md § 1 Region decks).
ENCOUNTER = ["ADVENTURE", "DUNGEON", "HIGHLAND", "CITY", "WOODLAND", "BRIDGE", "TUNNEL", "GRILIPUS", "VARTHRAX", "CADORUS"]


def load(name):
    return json.loads((EXT / name).read_text(encoding="utf-8"))


def main():
    rules = load("deck_rules.json")
    decks = load("decks.json")  # data_parse.py skips '#' lines (short decks), checked against deck_rules counts
    cards = {c["id"]: c for c in load("cards.json")}
    chars = load("characters.json")["characters"]
    effects = {}
    for f in sorted(glob.glob(str(EXT / "card_effects" / "*.json"))):
        for r in json.loads(pathlib.Path(f).read_text(encoding="utf-8")):
            effects[r["id"]] = r

    exp_names = {c["expansionId"]: c["expansion"] for c in chars if c.get("expansionId") is not None}
    expansions = []
    for sid, e in sorted(rules["expansions"].items(), key=lambda kv: int(kv[0])):
        eid = int(sid)
        rec = {
            "id": e["name"],
            "num": eid,
            "name": exp_names.get(eid) or NAME_FALLBACK[e["name"]],
            "normal": e["normal"],
            "ev": rules["build"]["function"],
        }
        if e["challenge"] != e["normal"]:
            rec["challenge"] = e["challenge"]
        if "short_rule_0x20" in e:
            rec["short"] = e["short_rule_0x20"]
            rec["challengeShort"] = e["challenge_short_rule_0x20"]
        expansions.append(rec)

    used = set()
    files = {}
    for e in expansions:
        for k in ("normal", "challenge", "short", "challengeShort"):
            if k in e:
                files[e[k]] = {sec: dict(sorted(ids.items())) for sec, ids in decks[e[k]].items() if ids}
                for ids in decks[e[k]].values():
                    used |= set(ids)

    # Base game counts (DAT-2 acceptance): a mismatch stops the build.
    base = files["basedeck"]
    want = {"ADVENTURE": 106, "SPELLS": 24, "PURCHASE": 28, "TALISMAN": 4}
    got = {s: sum(base.get(s, {}).values()) for s in want}
    if got != want:
        sys.exit(f"base deck counts {got} != {want} (DAT-2)")

    out_cards = {}
    for cid in sorted(used):
        c = cards[cid]
        rec = {"name": c.get("name") or cid, "kind": c.get("kind") or "Unknown", "text": c.get("text", ""),
               "ev": c.get("evidence", "")}
        if "enemy" in c:
            en = c["enemy"]
            rec["enemy"] = {"s": en["strength"], "c": en["craft"], "type": en["type"]}
            if not en["strength"] and not en["craft"]:
                rec["enemy"]["inPlay"] = True  # stats set in play (DAT-3 flag)
        elif c.get("kind") is None:
            rec["noNumbers"] = True  # Ancient Beasts: numbers not in code (DQ-4, chunk E2)
        r = effects.get(cid)
        if r:
            rec["fx"] = {
                "unknown": bool(r.get("unknown")),
                "out": [[o.get("roll"), [[x["effect"], x.get("amount"), x.get("who", "self")] for x in o["effects"]]]
                        for o in r.get("outcomes", [])],
                "cond": r.get("conditions", []),
                "ev": r.get("ev", []),
            }
        out_cards[cid] = rec

    characters = []
    for c in chars:
        if c["kind"] != "selectable":
            continue
        ab = c["evidence"].get("ctorAbilities", [])
        characters.append({
            "id": c["id"], "name": c["name"], "exp": c.get("expansionId"), "expName": c.get("expansion"),
            "align": c["alignment"], "start": c["start"],
            "s": c["strength"], "c": c["craft"], "l": c["life"], "f": c["fate"], "g": c["gold"],
            "twoStrDice": "Ability_TwoStrengthBattleDie" in ab,
            "ev": c["evidence"]["factory"],
        })
    characters.sort(key=lambda x: x["name"])
    n_doss = build_characters(chars)

    data = {
        "expansions": expansions,
        "files": files,
        "encounter": ENCOUNTER,
        "cards": out_cards,
        "characters": characters,
        "ev": {"merge": "10_decks_and_draws.md § 1 Merging", "regionDecks": "10_decks_and_draws.md § 1 Region decks",
               "battle": "30_battle.md § Attack score, § Dice", "effects": "card_effects/*.json (DAT-4)"},
    }
    OUT.parent.mkdir(exist_ok=True)
    OUT.write_text(json.dumps(data, ensure_ascii=False, sort_keys=True, separators=(",", ":")), encoding="utf-8")
    print(f"data.json: {len(expansions)} expansions, {len(files)} deck files, {len(out_cards)} cards, "
          f"{len(characters)} characters, {OUT.stat().st_size // 1024} KB")
    print(f"characters.json: {len(characters)} characters, {n_doss} dossiers, {OUT_CHARS.stat().st_size // 1024} KB")


# Packet header line, e.g. "S4 C2 L5 F1 Gold 1 | Neutral | Start: Tavern | Spells at start: 0 | Move: 1 die | ..."
PACKET_HEAD = re.compile(r"^S(\d+) C(\d+) L(\d+) F(\d+) Gold (\d+) \| (\w+) \| Start: ([^|]+?) \| Spells at start: (\d+) "
                         r"\| Move: (\d+) di", re.M)


def dossier(cid):
    """content/dossiers/<id>.md -> blocks [["h", text] | ["p", text] | ["ul", [items]]]; None when not written yet (CHR-2).
    The title line ('# Name') is dropped: the page already shows the name. Plain text only; the app escapes it."""
    f = DOSSIERS / f"{cid}.md"
    if not f.exists():
        return None
    blocks = []
    for line in f.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("# "):
            continue
        if line.startswith("## "):
            blocks.append(["h", line[3:].strip()])
        elif line.startswith("- "):
            if not blocks or blocks[-1][0] != "ul":
                blocks.append(["ul", []])
            blocks[-1][1].append(line[2:].strip())
        elif blocks and blocks[-1][0] == "p":
            blocks[-1][1] += " " + line
        else:
            blocks.append(["p", line])
    return blocks


def build_characters(chars):
    """data/characters.json for the Characters screens (CHR-1, CHR-2). Facts from characters.json, the plain-words
    lines from character_plain.json (hand-written from the cited codeNotes), dossiers from content/dossiers.
    Each fact is checked against the character's fact packet (data/characters/<id>.md header line): the page must
    match its packet (CHR-1 acceptance), so a mismatch stops the build. Portraits ship as WebP (A-provenance-guards)."""
    from assets import Shipper
    plain = load("character_plain.json")["characters"]
    sh = Shipper(str(APP), str(EXT.parent))
    out, errs, n_doss = [], [], 0
    for c in chars:
        if c["kind"] != "selectable":
            continue
        cid = c["id"]
        pk = (EXT / "characters" / f"{cid}.md").read_text(encoding="utf-8")
        m = PACKET_HEAD.search(pk)
        want = (c["strength"], c["craft"], c["life"], c["fate"], c["gold"], c["alignment"], c["start"],
                c["spellsAtStart"], c["movementDice"])
        if not m or (*map(int, m.groups()[:5]), m[6], m[7], int(m[8]), int(m[9])) != want:
            errs.append(f"{cid}: characters.json does not match its packet header")
        pl = plain.get(cid)
        if not pl or len(pl["abilities"]) != len(c["abilities"]) or len(pl["textVsCode"]) != len(c["textVsCode"]):
            errs.append(f"{cid}: character_plain.json out of step (ability or text-vs-code count)")
            continue
        abilities = []
        for a, p in zip(c["abilities"], pl["abilities"]):
            if not a["text"].startswith(p["text"]):
                errs.append(f"{cid}: plain line written for another ability text ({p['text']!r})")
            abilities.append({"t": a["text"], "p": p["plain"], "ev": a["implementedBy"]})
        for t, p in zip(c["textVsCode"], pl["textVsCode"]):
            if not t.startswith(p["code"]):
                errs.append(f"{cid}: plain text-vs-code line written for another entry ({p['code']!r})")
        rel = sh.ship(c["portrait"], "chars", name=cid, quality=85)
        doss = dossier(cid)
        n_doss += doss is not None
        exp = c.get("expansion") or ""
        out.append({
            "id": cid, "name": c["name"], "exp": c.get("expansionId"),
            # single-character packs carry a placeholder name in the code; the list groups them (CHR-1 filter)
            "expName": "Character packs" if exp.startswith("Character pack") else exp,
            "align": c["alignment"], "start": c["start"],
            "s": c["strength"], "c": c["craft"], "l": c["life"], "f": c["fate"], "g": c["gold"],
            "spells": c["spellsAtStart"], "move": c["movementDice"],
            "img": sh.ver(rel),
            "abilities": abilities,
            "tvc": [p["plain"] for p in pl["textVsCode"]],
            "dossier": doss,
            "ev": {"factory": c["evidence"]["factory"], "ctor": c["evidence"].get("ctor"),
                   "textVsCode": c["textVsCode"], "packet": f"_tal_extract/data/characters/{cid}.md"},
        })
    sh.check([x["img"] for x in out if x["img"]])
    errs += sh.errors
    if errs:
        sys.exit("characters: " + "; ".join(errs))
    sh.write_provenance()
    out.sort(key=lambda x: x["name"])
    OUT_CHARS.write_text(json.dumps({"characters": out}, ensure_ascii=False, sort_keys=True, separators=(",", ":")),
                         encoding="utf-8")
    return n_doss


if __name__ == "__main__":
    main()
