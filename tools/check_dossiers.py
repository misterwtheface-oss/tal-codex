"""check_dossiers.py — shape check for the character dossiers (CHR-2).

Every selectable character in `_tal_extract/data/characters.json` (kind == "selectable", the same filter as
build_data.py) must have `content/dossiers/<id>.md` in this exact shape:

    # <Name>                 (matches the character's name)
    <overview paragraph>     (2-3 sentences)
    ## Strengths             2-4 bullets
    ## Weaknesses            2-4 bullets
    ## How to play           3-5 bullets
    ## Watch out             optional, 1+ bullets

Body text (everything but heading lines) must be 130-260 words. No code addresses (0x...) or Class::Method names.

    python tools/check_dossiers.py        exit 1 on any problem
"""
import json
import pathlib
import re
import sys

APP = pathlib.Path(__file__).resolve().parent.parent
DOSS = APP / "content" / "dossiers"
CHARS = APP.parent / "_tal_extract" / "data" / "characters.json"

SECTIONS = [("Strengths", 2, 4, True), ("Weaknesses", 2, 4, True), ("How to play", 3, 5, True), ("Watch out", 1, 6, False)]
WORDS = (130, 260)
CODEISH = re.compile(r"0x[0-9a-fA-F]+|\b\w+::\w+|\bAbility_\w+")


def check(path, name):
    errs = []
    lines = path.read_text(encoding="utf-8").splitlines()
    while lines and not lines[-1].strip():
        lines.pop()
    if not lines or lines[0] != f"# {name}":
        errs.append(f"title must be '# {name}'")
    heads = [(i, l[3:].strip()) for i, l in enumerate(lines) if l.startswith("## ")]
    want = [s[0] for s in SECTIONS if s[3]]
    got = [h for _, h in heads]
    if got[:3] != want or any(h != "Watch out" for h in got[3:]) or len(got) > 4:
        errs.append(f"sections {got} (want {want} + optional 'Watch out')")
    first = heads[0][0] if heads else len(lines)
    overview = " ".join(l.strip() for l in lines[1:first] if l.strip())
    if not overview:
        errs.append("no overview paragraph")
    else:
        n = len(re.findall(r"[.!?](?:\s|$)", overview))
        if not 2 <= n <= 3:
            errs.append(f"overview has {n} sentences (want 2-3)")
    spec = {s[0]: s for s in SECTIONS}
    for k, (i, h) in enumerate(heads):
        end = heads[k + 1][0] if k + 1 < len(heads) else len(lines)
        body = [l for l in lines[i + 1:end] if l.strip()]
        bullets = [l for l in body if l.startswith("- ")]
        if len(bullets) != len(body):
            errs.append(f"'{h}' has non-bullet lines")
        if h in spec:
            lo, hi = spec[h][1], spec[h][2]
            if not lo <= len(bullets) <= hi:
                errs.append(f"'{h}' has {len(bullets)} bullets (want {lo}-{hi})")
    text = " ".join(l for l in lines if not l.startswith("#"))
    words = len(re.findall(r"[A-Za-z0-9][A-Za-z0-9'’\-]*", text))
    if not WORDS[0] <= words <= WORDS[1]:
        errs.append(f"{words} words (want {WORDS[0]}-{WORDS[1]})")
    m = CODEISH.search(text)
    if m:
        errs.append(f"code reference in text: {m.group(0)}")
    return errs, words


def main():
    chars = json.loads(CHARS.read_text(encoding="utf-8"))["characters"]
    sel = {c["id"]: c["name"] for c in chars if c["kind"] == "selectable"}
    bad = 0
    have = {p.stem for p in DOSS.glob("*.md")}
    for cid in sorted(set(sel) - have):
        print(f"MISSING {cid}.md")
        bad += 1
    for cid in sorted(have - set(sel)):
        print(f"EXTRA {cid}.md (not a selectable character)")
        bad += 1
    counts = []
    for cid in sorted(have & set(sel)):
        errs, words = check(DOSS / f"{cid}.md", sel[cid])
        counts.append(words)
        for e in errs:
            print(f"{cid}: {e}")
        bad += bool(errs)
    if counts:
        print(f"{len(counts)}/{len(sel)} dossiers, words {min(counts)}-{max(counts)}, {bad} with problems")
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
