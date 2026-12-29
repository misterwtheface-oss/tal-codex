"""build_data.py — Talisman Codex data build (DAT-1, D-006).

Reads the `_tal_extract` tables and writes `data/data.json` for the app. It only trims, joins and renames: every game
rule lives in the extract (deck merge rule: `_tal_extract/code/procedural/10_decks_and_draws.md` § 1), every number
keeps its evidence (`ev`). Nothing from `_tal_extract/code` ships (P2). Deterministic: sorted keys, no timestamps.

    python tools/build_data.py
"""
import glob
import json
import re
import pathlib
import sys

import build_art

APP = pathlib.Path(__file__).resolve().parent.parent
EXT = APP.parent / "_tal_extract" / "data"
OUT = APP / "data" / "data.json"

# Expansion display names: from characters.json `expansion` where a character carries it; the two without a
# character (Nether Realm, Deep Realms) are named from their deck files.
NAME_FALLBACK = {"netherrealm": "The Nether Realm", "deeprealms": "The Deep Realms"}

# Sections met on a board space (GameState::GetDeckFromBoardPosition, 10_decks_and_draws.md § 1 Region decks).
ENCOUNTER = ["ADVENTURE", "DUNGEON", "HIGHLAND", "CITY", "WOODLAND", "BRIDGE", "TUNNEL", "GRILIPUS", "VARTHRAX", "CADORUS"]


def load(name):
    return json.loads((EXT / name).read_text(encoding="utf-8"))


REGION = {"OUTER": "Outer Region", "MIDDLE": "Middle Region", "INNER": "Inner Region", "DUNGEON": "Dungeon",
          "HIGHLAND": "Highland", "CITY": "City", "WOODLAND": "Woodland", "DRAGON_REALM": "Dragon Realm",
          "DRAGON_TOWER": "Dragon Tower", "CATA_OUTER": "Cataclysm Outer Region",
          "CATA_MIDDLE": "Cataclysm Middle Region", "CATA_INNER": "Cataclysm Inner Region",
          "WRAITH_LORDS_DOMAIN": "Wraith Lord's Domain", "RAT_QUEENS_LAIR": "Rat Queen's Lair"}
# board.json encounter.deck text -> deck sections it draws from (GameState::GetDeckFromBoardPosition @ 0x1baf1a0).
DECK_OF = [("Adventure", ["ADVENTURE"]), ("Dungeon", ["DUNGEON"]), ("Highland", ["HIGHLAND"]), ("City", ["CITY"]),
           ("Woodland", ["WOODLAND"]), ("Bridge", ["BRIDGE"]), ("Dragon King", ["GRILIPUS", "VARTHRAX", "CADORUS"])]


def spaces():
    """Board spaces that draw each encounter deck: {section: [[region, [space names]]]} (IDX-3 "Where it fits").
    Only the square's region and encounter deck are used (both from code, board.json src); overlay terrains draw
    from their host region's deck and are left out."""
    board = load("board.json")
    out = {}
    for sq in board["squares"]:
        enc = sq.get("encounter") or {}
        deck = enc.get("deck") or ""
        if enc.get("type") != "draw" or sq["region"] not in REGION:
            continue
        for prefix, secs in DECK_OF:
            if deck.startswith(prefix):
                for sec in secs:
                    regs = out.setdefault(sec, {})
                    names = regs.setdefault(REGION[sq["region"]], [])
                    if sq["name"] not in names:
                        names.append(sq["name"])
                break
    rank = list(REGION.values())
    return {"ev": "board.json squares[].encounter.deck (GameState::GetDeckFromBoardPosition @ 0x1baf1a0)",
            "decks": {sec: [[r, sorted(n)] for r, n in sorted(regs.items(), key=lambda kv: rank.index(kv[0]))]
                      for sec, regs in sorted(out.items())}}


def main():
    rules = load("deck_rules.json")
    decks = load("decks.json")  # data_parse.py skips '#' lines (short decks), checked against deck_rules counts
    cards = {c["id"]: c for c in load("cards.json")}
    chars = load("characters.json")["characters"]
    objects = {o["id"]: o for o in load("objects.json")["objects"]}  # DAT-5 bonuses (32_objects.md)
    starting = load("starting_items.json")["items"]  # Ability_Starting* -> card (tools/starting_items.py)
    triggers = load("deck_triggers.json")["decks"]  # what draws each deck (tools/deck_triggers.py)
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

    # Starting items are cards too (their bonuses feed the fight odds).
    used |= {r["card"] for r in starting.values()}

    # Base game counts (DAT-2 acceptance): a mismatch stops the build.
    base = files["basedeck"]
    want = {"ADVENTURE": 106, "SPELLS": 24, "PURCHASE": 28, "TALISMAN": 4}
    got = {s: sum(base.get(s, {}).values()) for s in want}
    if got != want:
        sys.exit(f"base deck counts {got} != {want} (DAT-2)")

    # Library (IDX-2): every card, drawn from a deck or not.
    out_cards = {}
    for cid in sorted(cards):
        c = cards[cid]
        rec = {"name": c.get("name") or cid, "kind": c.get("kind") or "Unknown", "text": c.get("text", ""),
               "ev": c.get("evidence", "")}
        if "enemy" in c:
            en = c["enemy"]
            rec["enemy"] = e = {"s": en["strength"], "c": en["craft"], "type": en["type"]}
            if en.get("fought") is False:
                e["noFight"] = True  # never fought (Ganymai: AncientBeast defaults, cards.json note)
            elif en.get("statsFlag") or (not en["strength"] and not en["craft"]):
                e["inPlay"] = True  # stats set in play (DAT-3 flag; cards.json statsFlag / statsInPlay)
            elif en.get("statsInPlay"):
                e["vary"] = True  # printed number, changed in play (cards.json statsInPlay)
            if en.get("lives"):
                e["lives"] = en["lives"]
        elif c.get("kind") is None:
            rec["noNumbers"] = True  # no numbers in code (DQ-4)
        o = objects.get(cid)
        if o:  # item bonuses (DAT-5): numbers only when unconditional; conditional rows flagged
            num = lambda v: v if isinstance(v, int) else None
            item = {"k": o["kind"], "s": num(o["strengthBonus"]), "c": num(o["craftBonus"])}
            if o["strengthBonus"] == "conditional" or o["craftBonus"] == "conditional" or any(
                    b.get("condition") for b in o["bonuses"]):
                item["cond"] = True
            t = o.get("armourThreshold")
            if isinstance(t, int) and 0 < t < 7:  # 7 = no save by roll, 0 = custom rule (32_objects.md)
                item["save"] = t
            item["ev"] = (o["evidence"] or [""])[0]
            rec["item"] = item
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

    # Home deck of a card = the first deck section it sits in (encounter decks first): picks its frame and back.
    sections = {}
    for fname, secs in files.items():
        for sec, ids in secs.items():
            for cid in ids:
                sections.setdefault(cid, set()).add(sec)
    order = {s: i for i, s in enumerate(ENCOUNTER)}
    used_sections = set()
    for cid, secs in sections.items():
        out_cards[cid]["home"] = min(secs, key=lambda s: (order.get(s, 99), s))
        used_sections |= secs
    art, ui = build_art.build(EXT, out_cards, used_sections)
    for cid, rec in art.items():
        out_cards[cid].update(rec)

    characters = []
    for c in chars:
        if c["kind"] != "selectable":
            continue
        ab = [re.split(r"[ (]", a)[0] for a in c["evidence"].get("ctorAbilities", [])]
        characters.append({
            "id": c["id"], "name": c["name"], "exp": c.get("expansionId"), "expName": c.get("expansion"),
            "align": c["alignment"], "start": c["start"],
            "s": c["strength"], "c": c["craft"], "l": c["life"], "f": c["fate"], "g": c["gold"],
            "twoStrDice": "Ability_TwoStrengthBattleDie" in ab,
            "twoWeapons": "Ability_TwoStrengthWeapons" in ab,
            "items": [starting[a]["card"] for a in ab if a in starting],
            "ev": c["evidence"]["factory"],
        })
    characters.sort(key=lambda x: x["name"])

    names = {cid: (cards[cid].get("name") or cid) for cid in cards}
    trig = {sec: {"spaces": t["spaces"], "cards": sorted({names.get(i, i) for i in t["cards"]}), "other": t["other"]}
            for sec, t in triggers.items()}

    data = {
        "expansions": expansions,
        "triggers": trig,
        "dragonKing": {"decks": ["CADORUS", "GRILIPUS", "VARTHRAX"],
                       "ev": "GameState::PopulateDragonLords @ 0x1da1ce4; GameState::GetDragonKingDeckID @ 0x1da637c"},
        "files": files,
        "encounter": ENCOUNTER,
        "cards": out_cards,
        "characters": characters,
        "art": ui,
        "spaces": spaces(),
        "ev": {"merge": "10_decks_and_draws.md § 1 Merging", "regionDecks": "10_decks_and_draws.md § 1 Region decks",
               "battle": "30_battle.md § Attack score, § Dice", "effects": "card_effects/*.json (DAT-4)",
               "fate": "30_battle.md § Fate rerolls", "armour": "30_battle.md § Losing, armour, life loss",
               "items": "objects.json (DAT-5), starting_items.json", "trade": "30_battle.md § Trophies and trading"},
    }
    OUT.parent.mkdir(exist_ok=True)
    OUT.write_text(json.dumps(data, ensure_ascii=False, sort_keys=True, separators=(",", ":")), encoding="utf-8")
    print(f"data.json: {len(expansions)} expansions, {len(files)} deck files, {len(out_cards)} cards, "
          f"{len(characters)} characters, {OUT.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
