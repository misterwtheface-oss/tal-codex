"""build_art.py — card pictures and card pieces for the library (IDX-2..5, UI-1 card pieces; D-019).

Called from build_data.py. Copies and compresses, never invents:
  * card pictures from `_tal_extract/data/card_art.json` (the game's own lookup, DAT-6): the plain file for list rows
    (`art/s/`), the `c_` file for the card page (`art/c/`, `UIAdventureCard::SetLargeCardLayout` @ 0x20c85c0 sets
    "c_%s", DQ-5). A card with no proven picture gets none (no name-guess match, A-provenance-guards).
  * card frames, card backs, expansion emblems and stat badges from `assets/png/ui` (`art/ui/`), named by the texture
    strings in `UIAdventureCard::_SetCard` @ 0x20cab0c, `SetLargeCardLayout` @ 0x20c85c0 and
    `UIAdventureCard::SetExpansionIcon(UIElement*, int, CardIDType)` @ 0x20ce5a0 (see DESIGN.md § Card pieces).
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
BUDGET = 12 * 1024 * 1024  # IDX-5: all art together under 12 MB

# Display sizes. Textures are stored as squares; the game draws cards portrait. Rows show the small picture in the
# landscape window of the small frame, so it is stored at the window's shape (3:2); the c_ picture keeps its 128 px.
SMALL = (96, 64)
ROW_BACK = (64, 64)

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



def build(ext_data, cards, used_sections):
    """Write the art files; return (per-card {id: {a, b}}, ui block for data.json)."""
    src = ext_data.parent / "assets" / "png"
    wr = Writer(src)
    art = json.loads((ext_data / "card_art.json").read_text(encoding="utf-8"))["cards"]

    per_card, small_done, large_done = {}, {}, {}
    for r in art:
        if r["id"] not in cards:
            continue
        rec = {}
        if r.get("art"):
            if r["art"] not in small_done:
                im = wr.open(src / r["art"]).convert("RGB").resize(SMALL, Image.LANCZOS)
                small_done[r["art"]] = wr.put("s", r["tex"], im, 75)
            rec["a"] = small_done[r["art"]]
        if r.get("large"):
            if r["large"] not in large_done:
                im = wr.open(src / r["large"]).convert("RGB")
                if im.width > 128:
                    im = im.resize((128, 128), Image.LANCZOS)
                large_done[r["large"]] = wr.put("c", "c_" + r["tex"], im, 75)
            rec["b"] = large_done[r["large"]]
        per_card[r["id"]] = rec

    ui = {"frames": {}, "backs": {}, "emblems": {}, "stats": {}}
    cards_dir = wr.ui / "cards"
    frame_names = {"adventure"} | {FRAME[s] for s in used_sections if s in FRAME}
    for f in sorted(frame_names):
        rec = {}
        for kind, fname, seed in (("s", f"{f}bgsmallpic.png", (0.31, 0.5)),
                                  ("l", f"{f}bglargepiccombat.png", (0.55, 0.5))):
            p = cards_dir / fname
            if f == "remnant":
                p = cards_dir / fname.replace("remnant", "remnant_")
            if not p.exists():
                continue  # no such frame in the game files: the app uses the Adventure one (code default)
            im = wr.open(p)
            win, alpha = window(im, seed)
            rec[kind] = {"k": wr.put("ui", f"{f}_{kind}", im.convert("RGBA"), 85), "win": win}
            if not alpha:
                rec[kind]["top"] = True  # black window, no alpha: the picture is drawn over the frame
        if rec:
            ui["frames"][f] = rec
    if "s" not in ui["frames"].get("adventure", {}) or "l" not in ui["frames"]["adventure"]:
        sys.exit("adventure frames missing (default frame, 404 guard)")
    ui["frameOf"] = {s: f for s, f in FRAME.items() if f in ui["frames"] and s in used_sections}

    for sec in sorted(used_sections):
        b = BACK.get(sec)
        if not b:
            continue
        p = cards_dir / f"{b}_card_back.png"
        im = wr.open(p).convert("RGB")
        ui["backs"][sec] = {"l": wr.put("ui", f"{b}_back", im, 80),
                            "s": wr.put("ui", f"{b}_back_row", im.resize(ROW_BACK, Image.LANCZOS), 80)}
    if "ADVENTURE" not in ui["backs"]:
        sys.exit("adventure card back missing (default back, 404 guard)")

    for num, name in sorted(EMBLEM.items()):
        im = wr.open(wr.ui / "expansionicons" / f"{name}_icon.png").convert("RGBA")
        ui["emblems"][str(num)] = wr.put("ui", f"{name}_icon", im, 85)
    for s in STATS:
        im = wr.open(wr.ui / "buttons" / f"frame_{s}_button01.png").convert("RGBA")
        ui["stats"][s] = wr.put("ui", f"stat_{s}", im, 85)

    # Remove files from older builds; then the 404 guard over every key handed to the app.
    for p in OUT.rglob("*.webp"):
        if p.relative_to(OUT).as_posix() not in wr.keep:
            p.unlink()
    want = set()
    for rec in per_card.values():
        if "a" in rec:
            want.add(f"s/{rec['a']}.webp")
        if "b" in rec:
            want.add(f"c/{rec['b']}.webp")
    for f in ui["frames"].values():
        for v in f.values():
            want.add(f"ui/{v['k']}.webp")
    for v in ui["backs"].values():
        want |= {f"ui/{v['l']}.webp", f"ui/{v['s']}.webp"}
    want |= {f"ui/{k}.webp" for k in list(ui["emblems"].values()) + list(ui["stats"].values())}
    gone = [w for w in want if not (OUT / w).exists()]
    if gone:
        sys.exit(f"art keys without a file (404 guard): {gone[:5]}")
    size = sum((OUT / w).stat().st_size for w in want)
    if size > BUDGET:
        sys.exit(f"art total {size / 1e6:.1f} MB > 12 MB (IDX-5)")
    n_s = sum(1 for r in per_card.values() if "a" in r)
    print(f"art: {len(small_done)} small + {len(large_done)} card-page pictures for {n_s} cards, "
          f"{len(ui['frames'])} frames, {len(ui['backs'])} backs, {size / 1e6:.1f} MB")
    return per_card, ui
