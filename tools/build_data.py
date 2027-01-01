"""build_data.py — Talisman Codex data build (DAT-1, D-006).

Reads the `_tal_extract` tables and writes `data/data.json` (core, first load), `data/cardtext.json` (card text and
citations, on demand) and `data/characters.json` (Characters screens) for the app. It only trims, joins and renames: every game
rule lives in the extract (deck merge rule: `_tal_extract/code/procedural/10_decks_and_draws.md` § 1), every number
keeps its evidence (`ev`). Nothing from `_tal_extract/code` ships (P2). Deterministic: sorted keys, no timestamps.

    python tools/build_data.py
"""
import glob
import json
import pathlib
import re
import sys

import build_art

APP = pathlib.Path(__file__).resolve().parent.parent
EXT = APP.parent / "_tal_extract" / "data"
OUT = APP / "data" / "data.json"
OUT_CHARS = APP / "data" / "characters.json"
OUT_TEXT = APP / "data" / "cardtext.json"
OUT_BOARD = APP / "data" / "board.json"
OUT_EXPS = APP / "data" / "expansions.json"
DOSSIERS = APP / "content" / "dossiers"
SPACE_NOTES = APP / "content" / "spaces"
EXP_NOTES = APP / "content" / "expansions"
sys.path.insert(0, str(APP.parent / "tools" / "app"))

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
    sq_art = ui.pop("squares")  # board space pictures go into board.json (loaded with the Board), not data.json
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
    n_doss = build_characters(chars)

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
    # First load stays light: card text and code citations go to cardtext.json, fetched when a card page opens and
    # prefetched once the app is idle so it is cached for offline use (sw.js network-first data/*.json).
    text = {}
    for cid, rec in out_cards.items():
        t = [rec.pop("text", ""), rec.pop("ev", ""),
             (rec.get("fx") or {}).pop("ev", []), (rec.get("item") or {}).pop("ev", "")]
        text[cid] = t
    OUT_TEXT.write_text(json.dumps({"cols": ["text", "ev", "fxEv", "itemEv"], "cards": text}, ensure_ascii=False,
                                   sort_keys=True, separators=(",", ":")), encoding="utf-8")
    OUT.parent.mkdir(exist_ok=True)
    OUT.write_text(json.dumps(data, ensure_ascii=False, sort_keys=True, separators=(",", ":")), encoding="utf-8")
    print(f"data.json: {len(expansions)} expansions, {len(files)} deck files, {len(out_cards)} cards, "
          f"{len(characters)} characters, {OUT.stat().st_size // 1024} KB")
    print(f"cardtext.json: {len(text)} cards, {OUT_TEXT.stat().st_size // 1024} KB")
    print(f"characters.json: {len(characters)} characters, {n_doss} dossiers, {OUT_CHARS.stat().st_size // 1024} KB")
    build_board(set(out_cards), {c["id"] for c in characters}, sq_art)
    build_expansions({e["id"] for e in expansions})
    build_install()


def build_install():
    """Installability (UI-3): home-screen icons from the base game's Talisman card art, full bleed, plus the manifest.
    The square texture is shown about 3:2 on the game's small cards (DESIGN.md § Card pieces): widened to that first."""
    sys.path.insert(0, str(APP.parent / "tools" / "app"))
    from pwa import write_install
    write_install(str(APP), str(EXT.parent / "assets" / "png" / "base" / "base" / "cards" / "talisman.png"), {
        "name": "Talisman Codex", "short_name": "Talisman Codex",
        "description": "Deck contents, start-of-game odds and character dossiers for Talisman (digital edition).",
        "background_color": "#0c0b0a", "theme_color": "#0c0b0a"}, fill=1.0, aspect=(3, 2))
    print("install: manifest.webmanifest + 4 icons in assets/app/")


def build_expansions(exp_ids):
    """data/expansions.json for the Expansions section (EXP-1..6) from the extract's expansion_guide.json
    (tools/house_rules.py + tools/expansion_guide.py): house-rule tree, endings, roaming threats, per-expansion NPCs,
    board regions and the drafted notes in content/expansions/ (EXP-6). Deck figures are not here: the app works them
    out from data.json (formulas.js). Loaded when an expansion page opens (first load stays light, D-024)."""
    g = load("expansion_guide.json")
    sg = load("space_guide.json")
    exps = {}
    for eid in sorted(exp_ids):
        x = g["expansions"].get(eid, {})
        exps[eid] = {"npcs": x.get("npcs", []), "rules": x.get("rules", []), "endings": x.get("endings", []),
                     "threats": x.get("threats", []),
                     "regions": [r["label"] for r in sg["regions"] if r["exp"] == eid and r["id"] != "TERRAIN"],
                     "note": md_blocks(EXP_NOTES / f"{eid}.md")}
    orphans = sorted(f.stem for f in EXP_NOTES.glob("*.md") if f.stem not in exps)
    if orphans:
        sys.exit("expansion notes with no expansion: " + ", ".join(orphans))
    unknown = sorted({k for k in g["expansions"] if k not in exps})
    if unknown:
        sys.exit("expansion_guide ids the app does not know: " + ", ".join(unknown))
    out = {"rules": g["rules"], "endings": g["endings"], "threats": g["threats"], "roll1": g["roll1"], "exps": exps,
           "ev": "expansion_guide.json (tools/expansion_guide.py), house_rules.json (tools/house_rules.py)"}
    OUT_EXPS.write_text(json.dumps(out, ensure_ascii=False, sort_keys=True, separators=(",", ":")), encoding="utf-8")
    print(f"expansions.json: {len(exps)} expansions, {sum(1 for x in exps.values() if x['note'])} notes, "
          f"{len(g['rules'])} house rules, {len(g['endings'])} endings, {OUT_EXPS.stat().st_size // 1024} KB")


def note_slug(key):
    return re.sub(r"[^a-z0-9]+", "_", key.lower()).strip("_")


def build_board(card_ids, char_ids, sq_art):
    """data/board.json for the Board section (SPC-1..7) from the extract's space_guide.json (tools/space_guide.py),
    plus the drafted strategy notes in content/spaces/ (SPC-5). Loaded when the Board opens (first load stays light,
    D-024). Every interaction keeps its src (code | card text) and evidence; links to cards / characters the app does
    not carry are kept as plain names (counted, never dropped: P7). A note file that matches no space or region fails
    the build (no silent orphan). `art` = the painted picture of each of the space's squares (build_art, D-031)."""
    g = load("space_guide.json")
    spaces, unlinked = {}, 0
    for key, s in g["spaces"].items():
        inter = []
        for e in s["interactions"]:
            kind, _, ref = e["ref"].partition(":")
            ok = ref in (char_ids if kind == "char" else card_ids)
            unlinked += not ok
            inter.append({"n": e["name"], "g": e["group"], "src": e["src"], "ev": e["ev"], "how": e.get("how", ""),
                          **({"to": ("#/char/" if kind == "char" else "#/card/") + ref} if ok else {})})
        spaces[key] = {
            "name": s["name"], "region": s["region"], "exp": s["exp"], "n": len(s["squares"]), "type": s["type"],
            "draws": s["draws"], "deck": s["deck"], "line": s["line"], "dice": s["dice"],
            "table": [{k: r[k] for k in ("roll", "text", "tone", "p", "v") if k in r} for r in s["table"]],
            "cond": s["conditionsText"], "statRoll": s["statRoll"], "tests": s["tests"], "one": s["oneSpacePerTurn"],
            "unknowns": s["unknowns"], "ev": s["ev"], "src": s["src"], "inter": inter,
            "note": md_blocks(SPACE_NOTES / f"{note_slug(key)}.md"),
            "art": [sq_art[q] for q in s["squares"] if q in sq_art],
        }
    regions = [{**r, "note": md_blocks(SPACE_NOTES / f"region_{note_slug(r['id'])}.md")} for r in g["regions"]]
    known = {note_slug(k) for k in spaces} | {"region_" + note_slug(r["id"]) for r in regions}
    orphans = sorted(f.stem for f in SPACE_NOTES.glob("*.md") if f.stem not in known)
    if orphans:
        sys.exit("space notes with no space or region: " + ", ".join(orphans))
    mods = [{"n": m["name"], "kind": m["kind"], "effect": m["effect"], "src": m["src"], "ev": m["ev"],
             **({"to": "#/card/" + m["ref"][5:]} if m["ref"][5:] in card_ids else {})} for m in g["modifiers"]]
    OUT_BOARD.write_text(json.dumps({"regions": regions, "spaces": spaces, "modifiers": mods,
                                     "assumptions": g["assumptions"], "ev": "space_guide.json (tools/space_guide.py)"},
                                    ensure_ascii=False, sort_keys=True, separators=(",", ":")), encoding="utf-8")
    n_notes = sum(1 for s in spaces.values() if s["note"]) + sum(1 for r in regions if r["note"])
    print(f"board.json: {len(regions)} regions, {len(spaces)} spaces, {n_notes} notes, {unlinked} unlinked refs, "
          f"{OUT_BOARD.stat().st_size // 1024} KB")


# Packet header line, e.g. "S4 C2 L5 F1 Gold 1 | Neutral | Start: Tavern | Spells at start: 0 | Move: 1 die | ..."
PACKET_HEAD = re.compile(r"^S(\d+) C(\d+) L(\d+) F(\d+) Gold (\d+) \| (\w+) \| Start: ([^|]+?) \| Spells at start: (\d+) "
                         r"\| Move: (\d+) di", re.M)


def dossier(cid):
    """content/dossiers/<id>.md -> blocks (md_blocks); None when not written yet (CHR-2)."""
    return md_blocks(DOSSIERS / f"{cid}.md")


def md_blocks(f):
    """Drafted text file -> blocks [["h", text] | ["p", text] | ["ul", [items]]]; None when the file does not exist.
    The title line ('# Name') is dropped: the page already shows the name. Plain text only; the app escapes it.
    Used for dossiers (CHR-2) and space / region strategy notes (SPC-5)."""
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


# Character orb = the game's own round character token (D-031): "frame_<portrait>01" beside the portrait in the same
# chars folder (Steam PC texture, 512 px), cut to its gold ring (same box on every token, measured) with a smooth round
# edge, since the texture's corners are black, not transparent.
TOKEN_BOX = (65, 65, 446, 446)


def token_path(portrait):
    d, f = portrait.rsplit("/", 1)
    return f"{d.replace('assets/png/', 'assets/pc_png/', 1)}/frame_{f[:-4]}01.png"


def round_token(ims):
    from PIL import Image, ImageDraw
    im = ims[0]  # Shipper crops to TOKEN_BOX afterwards; the round mask is drawn on that box, 4x then reduced
    m = Image.new("L", (im.width * 4, im.height * 4), 0)
    ImageDraw.Draw(m).ellipse(tuple(v * 4 for v in TOKEN_BOX), fill=255)
    im.putalpha(m.resize(im.size, Image.LANCZOS))
    return im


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
        rel = sh.ship(token_path(c["portrait"]), "chars", name=cid, size=320, quality=85, box=TOKEN_BOX, fn=round_token)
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
