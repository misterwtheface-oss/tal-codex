"""build_art.py — card pictures and card pieces for the library (IDX-2..5, UI-1 card pieces; D-019).

Called from build_data.py. Copies and compresses, never invents:
  * card pictures from `_tal_extract/data/card_art.json` (the game's own lookup, DAT-6): the `c_` file
    (`UIAdventureCard::SetLargeCardLayout` @ 0x20c85c0 sets "c_%s", DQ-5), or the plain file for the 34 cards that have
    no `c_` one. One drawing for list rows and the card page (D-031): the picture in the large frame's window, stored at
    the window's shape (the game stretches its square texture the same way) in two sizes, `art/r/` (rows) and
    `art/c/` (card page). A card with no proven picture gets none (no name-guess match, A-provenance-guards).
  * card frames, card backs, expansion emblems and stat badges (`art/ui/`), named by the texture
    strings in `UIAdventureCard::_SetCard` @ 0x20cab0c, `SetLargeCardLayout` @ 0x20c85c0 and
    `UIAdventureCard::SetExpansionIcon(UIElement*, int, CardIDType)` @ 0x20ce5a0 (see DESIGN.md § Card pieces).
  * board space pictures (`art/sq/`): `GameBoard::m_boardSquareDefs` @ 0x323b100 (.data, 246 records of 0x58 bytes,
    record i = SquareID i; the "<n>_<Name>_A" texture name at +0x38), drawn unrotated as on the game's flat board
    map `ui/full_board`; the dark unused margin of the square texture is trimmed.
Source: `_tal_extract/assets/pc_png/` (Steam PC packs, 4x the Android textures, `_tal_extract/tools/pc_packs.py`, D-031).
Resizing is Pillow Lanczos only (G-no-ai-scaler), output WebP. File names carry the first 8 hex of their md5, so a
changed picture gets a new URL (A-cache-bust) and the service worker's art cache never serves a stale one.
404 guards: a missing source file stops the build; every key written into the data is checked against a file on disk.
"""
import hashlib
import io
import json
import pathlib
import sys
from collections import deque

from PIL import Image

APP = pathlib.Path(__file__).resolve().parent.parent
OUT = APP / "app" / "art"
BUDGET = 55 * 1024 * 1024  # IDX-5 (D-031): all art together under 55 MB; pictures load as they scroll into view

# Stored sizes (device px). Textures are stored as squares; the game draws cards portrait (2:3), which makes the large
# frame's picture window about 3:4. Card page card: up to 260 css px wide; row card: 48 css px wide.
PIC_PAGE, PIC_ROW = (300, 400), (120, 160)
CARD_PAGE, CARD_ROW = (400, 600), (144, 216)
SQ_MAX = 640  # board space picture, longest side

# Board space pictures turned upright (user 2027-01-01). The game stores them as its flat board map `ui/full_board`
# draws them: seen from the bottom edge, so spaces on the other sides lie sideways or upside-down. Ringed boards (base
# 0-48, Cataclysm 197-245 = base + 197): each ring runs counter-clockwise from its top-right corner (outer 6 a side,
# middle 4, inner 2; checked on the map); a space is upright with its own outer edge at the bottom: top side 180,
# left side 90 (counter-clockwise), bottom side 0, right side -90. Corners and the Crown lie diagonally and were
# picked by eye, as were the expansion boards (checked at all four turns: sky up, trunks up, doors / figures upright);
# their top-down spaces with no up (most Dungeon and Highland ones, the Dragon Tower floor) stay as stored.
SQ_CORNER = {0: -90, 6: 180, 12: 0, 18: 0, 24: 180, 28: 180, 32: 0, 36: 0, 40: 180, 42: 180, 44: 0, 46: 0, 48: -90}
# 197: the Cataclysm Chapel is a different picture from the base one
SQ_TURN = {70: 90, 145: -90, 197: 180, **{i: -90 for i in (*range(107, 116), *range(125, 131))},  # City vertical arm
           **{i: 90 for i in (162, 163, 164, *range(176, 185))}, **{i: 180 for i in range(186, 191)}}  # Woodland


def sq_turn(sq):
    """Degrees (counter-clockwise, PIL) that turn board space `sq` (SquareID) upright; see above."""
    if sq in SQ_TURN:
        return SQ_TURN[sq]
    base = sq - 197 if 197 <= sq <= 245 else sq
    if base > 48:
        return 0
    if base in SQ_CORNER:
        return SQ_CORNER[base]
    for lo, n in ((0, 6), (24, 4), (40, 2)):
        if lo <= base < lo + 4 * n:
            return (180, 90, 0, -90)[(base - lo) // n]
    return 0

# Deck section -> card frame (small = "<X>BgSmallPic" in _SetCard, large = "<X>BgLargePicCombat" in
# SetLargeCardLayout). Sections without their own frame fall to the code's default branch: Adventure.
FRAME = {"ADVENTURE": "adventure", "DUNGEON": "dungeon", "HIGHLAND": "highland", "CITY": "city",
         "WOODLAND": "woodland", "BRIDGE": "bridge", "TUNNEL": "tunnel", "GRILIPUS": "grilipus",
         "VARTHRAX": "varthrax", "CADORUS": "cadorus", "SPELLS": "spells", "TREASURE": "treasure", "RELIC": "relic",
         "NETHER": "nether", "REMNANT": "remnant", "MATERIAL": "material", "HARBINGER": "harbinger",
         "SPIRIT": "spirit", "TALISMAN": "talisman", "DENIZEN": "denizen", "WANTED": "wantedcard",
         "PURCHASE": "objects"}
# Deck section -> card back ("<X>_Card_Back" strings in _SetCard; the rest matched to the deck by file name, marked
# "by name" in DESIGN.md).
BACK = {"ADVENTURE": "adventure", "SPELLS": "spell", "PURCHASE": "purchase", "TALISMAN": "talisman",
        "DUNGEON": "dungeon", "HIGHLAND": "highland", "CITY": "city", "WOODLAND": "woodland", "BRIDGE": "bridge",
        "TUNNEL": "tunnel", "GRILIPUS": "grilipus", "VARTHRAX": "varthrax", "CADORUS": "cadorus",
        "HARBINGER": "harbinger", "TREASURE": "treasure", "RELIC": "relic", "NETHER": "nether",
        "REMNANT": "remnant", "MATERIAL": "material", "SPIRIT": "spirit", "DENIZEN": "denizen",
        "TERRAIN": "terrain", "WANTED": "wanted", "PATH": "path", "DESTINY": "destiny", "QUEST_REWARDS":
        "quest_reward", "WARLOCK": "quest", "BEAST_REWARD": "beast_reward", "BEASTS": "beast", "POTIONS": "potion",
        "PETS": "pet", "STABLES": "stables", "ARMOURY": "armoury", "EMPORIUM": "magicemporium",
        "ARMAGEDDON_OMEN": "armageddon_omen", "DEAD_OMEN": "rise_of_the_dead_omen",
        "SHATTERED_OMEN": "shattered_world_omen", "STARS_OMEN": "stars_align_omen"}
# Expansion number (Card +0x54) -> emblem, from the SetExpansionIcon switch (0 = Base: no emblem).
EMBLEM = {1: "reaper", 2: "frostmarch", 3: "dungeon", 4: "highlands", 5: "sacredpool", 6: "city", 23: "netherrealm",
          24: "bloodmoon", 28: "firelands", 29: "dragon", 30: "harbinger", 34: "deeprealm", 35: "woodlands",
          37: "cataclysm", 38: "spirit", 39: "ancientbeasts", 41: "clockworkkingdom"}
STATS = ["strength", "craft", "life", "fate", "gold"]  # "Frame_<Stat>_Button01" textures (plain strings in libGame.so)


class Writer:
    def __init__(self, src):
        self.src = src
        self.ui = src / "ui" / "ui" / "ui"
        self.keep = set()
        self.total = 0

    def put(self, sub, name, im, q, lossless=False):
        buf = io.BytesIO()
        im.save(buf, "WEBP", quality=q, method=6, lossless=lossless)
        b = buf.getvalue()
        key = f"{name}.{hashlib.md5(b).hexdigest()[:8]}"
        rel = f"{sub}/{key}.webp"
        path = OUT / rel
        if not path.exists() or path.read_bytes() != b:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(b)
        self.keep.add(rel)
        self.total += len(b)
        return key

    def open(self, path):
        if not path.exists():
            sys.exit(f"art source missing: {path} (404 guard)")
        return Image.open(path)


def window(im, seed):
    """Picture window of a frame texture as [left, top, width, height] in % of the texture: the transparent (or, for
    frames without alpha, black) region connected to `seed` (y, x)."""
    rgba = im.convert("RGBA")
    w, h = rgba.size
    px = rgba.load()
    open_ = lambda x, y: px[x, y][3] < 128 or max(px[x, y][:3]) < 30
    sy, sx = int(seed[0] * h), int(seed[1] * w)
    if not open_(sx, sy):
        sys.exit(f"frame window seed not open at {sx},{sy}")
    seen = {(sx, sy)}
    q = deque([(sx, sy)])
    while q:
        x, y = q.popleft()
        for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
            if 0 <= nx < w and 0 <= ny < h and (nx, ny) not in seen and open_(nx, ny):
                seen.add((nx, ny))
                q.append((nx, ny))
    xs = [p[0] for p in seen]
    ys = [p[1] for p in seen]
    alpha = any(px[x, y][3] < 128 for x, y in list(seen)[:64])
    r = lambda v, d: round(100 * v / d, 2)
    return [r(min(xs), w), r(min(ys), h), r(max(xs) - min(xs) + 1, w), r(max(ys) - min(ys) + 1, h)], alpha



def trim(im):
    """Cut the unused margin off a board space texture: outer rows / columns that are flat (pixel spread under 10) or
    near black / white (mean under 14 or over 235). Some textures fill that margin black, some white."""
    from PIL import ImageStat
    g = im.convert("L")
    w, h = g.size
    used = lambda box: (lambda s: s.stddev[0] >= 10 and 14 <= s.mean[0] <= 235)(ImageStat.Stat(g.crop(box)))
    xs = [x for x in range(w) if used((x, 0, x + 1, h))]
    ys = [y for y in range(h) if used((0, y, w, y + 1))]
    return im.crop((xs[0], ys[0], xs[-1] + 1, ys[-1] + 1)) if xs and ys else im


def build(ext_data, cards, used_sections):
    """Write the art files; return (per-card {id: {a, b}}, ui block for data.json)."""
    src = ext_data.parent / "assets" / "pc_png"
    wr = Writer(src)
    art = json.loads((ext_data / "card_art.json").read_text(encoding="utf-8"))["cards"]

    per_card, done = {}, {}
    for r in art:
        if r["id"] not in cards:
            continue
        pic = r.get("large") or r.get("art")
        if not pic:
            per_card[r["id"]] = {}
            continue
        if pic not in done:
            im = wr.open(src / pic).convert("RGB")
            name = ("c_" if r.get("large") else "") + r["tex"]
            done[pic] = (wr.put("r", name, im.resize(PIC_ROW, Image.LANCZOS), 72),
                         wr.put("c", name, im.resize(PIC_PAGE, Image.LANCZOS), 78))
        per_card[r["id"]] = {"a": done[pic][0], "b": done[pic][1]}

    ui = {"frames": {}, "backs": {}, "emblems": {}, "stats": {}, "squares": {}}
    cards_dir = wr.ui / "cards"
    frame_names = {"adventure"} | {FRAME[s] for s in used_sections if s in FRAME}
    for f in sorted(frame_names):
        p = cards_dir / f"{f}bglargepiccombat.png"
        if f == "remnant":
            p = cards_dir / "remnant_bglargepiccombat.png"
        if not p.exists():
            continue  # no such frame in the game files: the app uses the Adventure one (code default)
        im = wr.open(p).convert("RGBA")
        win, alpha = window(im.resize((256, 256), Image.LANCZOS), (0.55, 0.5))
        rec = {"k": wr.put("ui", f"{f}_l", im.resize(CARD_PAGE, Image.LANCZOS), 85),
               "kr": wr.put("ui", f"{f}_lr", im.resize(CARD_ROW, Image.LANCZOS), 85), "win": win}
        if not alpha:
            rec["top"] = True  # black window, no alpha: the picture is drawn over the frame
        ui["frames"][f] = rec
    if "adventure" not in ui["frames"]:
        sys.exit("adventure frames missing (default frame, 404 guard)")
    ui["frameOf"] = {s: f for s, f in FRAME.items() if f in ui["frames"] and s in used_sections}

    for sec in sorted(used_sections):
        b = BACK.get(sec)
        if not b:
            continue
        p = cards_dir / f"{b}_card_back.png"
        im = wr.open(p).convert("RGB")
        ui["backs"][sec] = {"l": wr.put("ui", f"{b}_back", im.resize(CARD_PAGE, Image.LANCZOS), 80),
                            "s": wr.put("ui", f"{b}_back_row", im.resize(CARD_ROW, Image.LANCZOS), 80)}
    if "ADVENTURE" not in ui["backs"]:
        sys.exit("adventure card back missing (default back, 404 guard)")

    for num, name in sorted(EMBLEM.items()):
        im = wr.open(wr.ui / "expansionicons" / f"{name}_icon.png").convert("RGBA").resize((96, 96), Image.LANCZOS)
        ui["emblems"][str(num)] = wr.put("ui", f"{name}_icon", im, 85)
    for s in STATS:
        im = wr.open(wr.ui / "buttons" / f"frame_{s}_button01.png").convert("RGBA").resize((128, 128), Image.LANCZOS)
        ui["stats"][s] = wr.put("ui", f"stat_{s}", im, 85)

    for r in json.loads((ext_data / "board_art.json").read_text(encoding="utf-8"))["squares"]:
        im = trim(wr.open(src / r["file"]).convert("RGB")).rotate(sq_turn(r["square"]), expand=True)
        im.thumbnail((SQ_MAX, SQ_MAX), Image.LANCZOS)
        ui["squares"][r["id"]] = wr.put("sq", r["tex"].lower(), im, 78)

    # Remove files from older builds; then the 404 guard over every key handed to the app.
    for p in OUT.rglob("*.webp"):
        if p.relative_to(OUT).as_posix() not in wr.keep:
            p.unlink()
    want = set()
    for rec in per_card.values():
        if "a" in rec:
            want |= {f"r/{rec['a']}.webp", f"c/{rec['b']}.webp"}
    for f in ui["frames"].values():
        want |= {f"ui/{f['k']}.webp", f"ui/{f['kr']}.webp"}
    want |= {f"sq/{k}.webp" for k in ui["squares"].values()}
    for v in ui["backs"].values():
        want |= {f"ui/{v['l']}.webp", f"ui/{v['s']}.webp"}
    want |= {f"ui/{k}.webp" for k in list(ui["emblems"].values()) + list(ui["stats"].values())}
    gone = [w for w in want if not (OUT / w).exists()]
    if gone:
        sys.exit(f"art keys without a file (404 guard): {gone[:5]}")
    size = sum((OUT / w).stat().st_size for w in want)
    if size > BUDGET:
        sys.exit(f"art total {size / 1e6:.1f} MB > {BUDGET // 2**20} MB (IDX-5, D-031)")
    n_s = sum(1 for r in per_card.values() if "a" in r)
    print(f"art: {len(done)} pictures for {n_s} cards, {len(ui['squares'])} board spaces, "
          f"{len(ui['frames'])} frames, {len(ui['backs'])} backs, {size / 1e6:.1f} MB")
    return per_card, ui
