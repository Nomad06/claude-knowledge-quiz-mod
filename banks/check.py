"""Check a generated question bank: python3 -I check.py <exam>.jsonl [guide.json]

Prints problems and balance statistics. Exit code 1 if any structural problem.
"""
import collections
import difflib
import json
import re
import sys

path = sys.argv[1]
guide = json.load(open(sys.argv[2], encoding="utf-8")) if len(sys.argv) > 2 else None
qs, problems = [], []
for n, line in enumerate(open(path, encoding="utf-8"), 1):
    line = line.strip()
    if not line:
        continue
    try:
        qs.append(json.loads(line))
    except json.JSONDecodeError as e:
        problems.append(f"line {n}: invalid JSON ({e})")

FIELDS = {"id", "exam", "guide", "domain", "skill", "pick", "question", "options", "correct", "explanation", "sources"}
ids = collections.Counter(q.get("id") for q in qs)
domains = {d["name"] for d in guide["domains"]} if guide else None
for q in qs:
    i = q.get("id")
    missing = FIELDS - q.keys()
    if missing:
        problems.append(f"{i}: missing {sorted(missing)}")
        continue
    if ids[i] > 1:
        problems.append(f"{i}: duplicate id")
    o, c = q["options"], q["correct"]
    if len(o) != 4 or len(set(o)) != 4:
        problems.append(f"{i}: needs 4 distinct options")
    if q["pick"] not in (1, 2) or len(c) != q["pick"] or len(set(c)) != len(c) or any(not 0 <= k < len(o) for k in c):
        problems.append(f"{i}: pick/correct mismatch")
    if q["pick"] == 2 and "(Pick 2)" not in q["question"]:
        problems.append(f"{i}: two-answer question must end with (Pick 2)")
    if domains and q["domain"] not in domains:
        problems.append(f"{i}: unknown domain {q['domain']!r}")
    if not q["sources"] or not all(str(s).startswith("https://") for s in q["sources"]):
        problems.append(f"{i}: sources must be https URLs")
    if re.search(r"\b(option|answer|choice)s? [A-D]\b|\(?[A-D]\)\s|long(er|est)? (option|answer)|short(er|est)? (option|answer)", q["explanation"], re.I):
        problems.append(f"{i}: explanation refers to letters or option length")

print(f"{len(qs)} questions in {path}")
for p in problems:
    print("PROBLEM", p)

ok = [q for q in qs if FIELDS <= q.keys() and len(q["options"]) == 4]
dist = collections.Counter(q["domain"] for q in ok)
print("\nDomain counts" + (" (target)" if guide else ""))
for d, n in sorted(dist.items(), key=lambda x: -x[1]):
    t = next((x.get("target") for x in guide["domains"] if x["name"] == d), "?") if guide else ""
    print(f"  {n:4} {t!s:>5}  {d}")
two = [q for q in ok if q["pick"] == 2]
print(f"\nTwo-answer questions: {len(two)} ({len(two) / max(len(ok), 1):.0%}); aim for 15-25%")

one = [q for q in ok if q["pick"] == 1]
if one:
    rank = collections.Counter(sum(len(x) > len(q["options"][q["correct"][0]]) for x in q["options"]) for q in one)
    print("Single-answer: rank of correct option by length (0 = longest):",
          {k: f"{v / len(one):.0%}" for k, v in sorted(rank.items())}, "-> aim for about 25% each")
    pos = collections.Counter(q["correct"][0] for q in one)
    print("Single-answer: correct position:", dict(sorted(pos.items())))
if two:
    hit = sum(set(sorted(range(4), key=lambda k: -len(q["options"][k]))[:2]) == set(q["correct"]) for q in two)
    print(f"Two-answer: two longest options are exactly the answer in {hit / len(two):.0%} (chance 17%)")
    short = sum(min(range(4), key=lambda k: len(q["options"][k])) in q["correct"] for q in two)
    print(f"Two-answer: shortest option is one of the answers in {short / len(two):.0%} (chance 50%)")

# An option that explains itself ("..., so that ...", "..., since ...") should be right about as often as one that does not.
REASON = re.compile(r"(,| ) ?so( that)? |\bsince\b|\bbecause\b|, which |\bin order to\b", re.I)
with_reason = [k in q["correct"] for q in ok for k, x in enumerate(q["options"]) if REASON.search(x)]
without = [k in q["correct"] for q in ok for k, x in enumerate(q["options"]) if not REASON.search(x)]
if with_reason and without:
    print(f"Reason clause: correct in {sum(with_reason) / len(with_reason):.0%} of options that have one "
          f"and {sum(without) / len(without):.0%} of options that do not -> aim for similar shares")
bare = [q["id"] for q in ok if sorted(k for k, x in enumerate(q["options"]) if not REASON.search(x)) == sorted(q["correct"])]
print(f"Answer is exactly the options with no reason clause: {len(bare)} {bare[:15]} -> keep near 0")

lonely = [q["id"] for q in one if len(q["options"][q["correct"][0]]) > 1.25 * max(len(x) for k, x in enumerate(q["options"]) if k != q["correct"][0])]
print(f"Correct answer >25% longer than every distractor: {len(lonely)} {lonely[:15]}")

crutch = collections.Counter()
for q in ok:
    for k, x in enumerate(q["options"]):
        if k not in q["correct"]:
            for w in re.findall(r"temperature|larger model|bigger model|always|never", x, re.I):
                crutch[w.lower()] += 1
print("Wrong-option crutch words:", dict(crutch), "-> keep each low")

texts = [(q["id"], q["question"]) for q in ok]
near = []
for a in range(len(texts)):
    for b in range(a + 1, len(texts)):
        if difflib.SequenceMatcher(None, texts[a][1], texts[b][1], autojunk=False).ratio() > 0.7:
            near.append((texts[a][0], texts[b][0]))
print(f"Near-duplicate question pairs: {len(near)} {near[:15]}")
sys.exit(1 if problems else 0)
