#!/usr/bin/env python3
"""Studies Codeforces rounds and writes static/contest/model.json for /contest.

    python3 scripts/contest-model/build.py            # fetch what is new, rebuild
    python3 scripts/contest-model/build.py --no-fetch # rebuild from rounds.json

problemset.problems lists a problem shared by a Div. 1 / Div. 2 pair under only
one of the two rounds, so the true problem list of a round has to come from its
standings. Those are large and limited to one request every two seconds, so the
parts that matter are kept in rounds.json and only new rounds (or rounds whose
problems had no rating yet) are fetched again.
"""
import argparse, datetime, json, re, sys, time, urllib.request
from collections import defaultdict
from pathlib import Path

HERE = Path(__file__).parent
ROUNDS = HERE / "rounds.json"
OUT = HERE.parent.parent / "static" / "contest" / "model.json"
SINCE = 1672531200  # 2023-01-01. Rounds from here on are the templates.
_last = 0.0


def api(method):
    global _last
    for attempt in range(4):
        time.sleep(max(0, 2.1 - (time.time() - _last)))
        _last = time.time()
        try:
            req = urllib.request.Request("https://codeforces.com/api/" + method, headers={"User-Agent": "contest-model"})
            with urllib.request.urlopen(req, timeout=90) as r:
                return json.load(r)["result"]
        except Exception as e:
            print(f"  {method}: {e}", file=sys.stderr)
            time.sleep(5 * (attempt + 1))
    return None


def kind(name):
    """The sort of rated round a contest is, or None."""
    if re.search(r"unrated|kotlin|april fools|testing round", name, re.I):
        return None
    if "Educational" in name:
        return "edu"
    if re.search(r"Div\. ?1 ?\+ ?Div\. ?2|Global Round|Good Bye|Hello 20|^think-cell Round|^Refact\.ai", name):
        return "global"
    for d in "4312":
        if re.search(rf"Div\. ?{d}", name):
            return "div" + d
    return None


def summarise(r):
    """The parts of a standings response the model needs."""
    c, probs = r["contest"], r["problems"]
    rows = [x["problemResults"] for x in r["rows"] if x["party"]["participantType"] == "CONTESTANT"]
    rows = [x for x in rows if any(q["points"] > 0 or q["rejectedAttemptCount"] for q in x)]
    # Fraction of a problem's points lost per minute, read off the clean solve that pins it best.
    rate, best = None, 0
    if c["type"] == "CF":
        for x in rows:
            for p, q in zip(probs, x):
                pts, m = p.get("points"), q.get("bestSubmissionTimeSeconds", 0) // 60
                if pts and m >= 10 and not q["rejectedAttemptCount"] and q["points"] > 0.35 * pts and pts * m > best:
                    rate, best = (pts - q["points"]) / pts / m, pts * m
    return {
        "rate": rate, "active": len(rows),
        "solved": [sum(x[k]["points"] > 0 for x in rows) for k in range(len(probs))],
        "problems": [[p["index"], p["name"], p.get("rating"), p.get("points")] for p in probs],
    }


def snap(rate, minutes):
    """Points fall by 1/250 a minute, stretched for some lengths of round. Removes rounding noise."""
    return min((k / 250 for k in (1, 120 / minutes, 0.8, 2 / 3)), key=lambda x: abs(x - rate))


def fetch(rounds):
    contests = [c for c in api("contest.list") if c["phase"] == "FINISHED" and kind(c["name"])]
    problems = api("problemset.problems")["problems"]
    at, own = defaultdict(int), defaultdict(int)
    for c in contests:
        at[c["startTimeSeconds"]] += 1
    for p in problems:
        own[p["contestId"]] += 1
    todo = []
    for c in contests:
        have = rounds.get(str(c["id"]))
        if have:
            stale = time.time() - c["startTimeSeconds"] < 120 * 86400 and any(p[2] is None for p in have["problems"])
        else:
            stale = c["startTimeSeconds"] >= SINCE or (at[c["startTimeSeconds"]] > 1 and own[c["id"]] < 5)
        if stale:
            todo.append(c["id"])
    print(f"{len(todo)} rounds to fetch, about {len(todo) * 3 // 60 + 1} min")
    for i, cid in enumerate(todo):
        r = api(f"contest.standings?contestId={cid}")
        if r:
            rounds[str(cid)] = summarise(r)
        if i % 20 == 19:
            save(rounds)
    save(rounds)
    return contests, problems


def save(rounds):
    body = ",\n".join(f'"{k}":' + json.dumps(rounds[k], ensure_ascii=False, separators=(",", ":")) for k in sorted(rounds, key=int))
    ROUNDS.write_text("{\n" + body + "\n}\n")


def build(contests, problems, rounds):
    info = {c["id"]: c for c in contests if kind(c["name"])}
    at = defaultdict(list)
    for c in info.values():
        at[c["startTimeSeconds"]].append(c["id"])
    by_name = {(p["contestId"], p["name"]): p for p in problems}
    own = defaultdict(list)
    for p in problems:
        own[p["contestId"]].append(p)

    # Every (contest, index) a problem was used as, keyed by its problemset entry.
    uses, lists = defaultdict(list), {}
    for cid, c in info.items():
        r, slots = rounds.get(str(cid)), []
        if r:
            for idx, name, rating, pts in r["problems"]:
                p = next((by_name[s, name] for s in [cid] + at[c["startTimeSeconds"]] if (s, name) in by_name), None)
                slots.append((idx, p, pts))
        else:
            slots = [(p["index"], p, p.get("points")) for p in own[cid]]
        slots.sort(key=lambda s: (s[0][0], s[0][1:]))
        lists[cid] = slots
        for idx, p, _ in slots:
            if p:
                uses[p["contestId"], p["index"]].append((cid, idx))

    tags = sorted({t for p in problems for t in p["tags"]} - {"*special"})
    tag_no = {t: i for i, t in enumerate(tags)}
    code = {"div1": "1", "div2": "2", "div3": "3", "div4": "4", "edu": "E", "global": "G"}
    pool, where = [], {}
    for p in problems:
        key = (p["contestId"], p["index"])
        if key not in uses or "rating" not in p or "*special" in p["tags"]:
            continue
        where[key] = len(pool)
        # [contest, index, name, rating, tags, year, uses]; a use is "contest/index/kind".
        year = datetime.datetime.fromtimestamp(info[uses[key][0][0]]["startTimeSeconds"], datetime.timezone.utc).year
        pool.append([p["contestId"], p["index"], p["name"], p["rating"], [tag_no[t] for t in p["tags"] if t in tag_no],
                     year, [f"{c}/{i}/{code[kind(info[c]['name'])]}" for c, i in uses[key]]])

    templates, skipped = [], []
    for cid, slots in sorted(lists.items()):
        c = info[cid]
        if c["startTimeSeconds"] < SINCE:
            continue
        r = rounds.get(str(cid))
        keys = [p and (p["contestId"], p["index"]) for _, p, _ in slots]
        cf = c["type"] == "CF"
        if not r or len(slots) < 4 or any(k not in where for k in keys) or (cf and (not r["rate"] or any(not s[2] for s in slots))):
            skipped.append(cid)
            continue
        solved = {q[0]: n for q, n in zip(r["problems"], r["solved"])}
        templates.append({
            "id": cid, "kind": kind(c["name"]), "name": c["name"], "start": c["startTimeSeconds"],
            "min": c["durationSeconds"] // 60, "rate": round(snap(r["rate"], c["durationSeconds"] / 60), 8) if cf else None,
            "slots": [[idx, where[k], pts if cf else None, round(solved[idx] / max(1, r["active"]), 4)]
                      for (idx, _, pts), k in zip(slots, keys)],
        })
    print(f"{len(pool)} problems, {len(templates)} template rounds, {len(skipped)} recent rounds skipped (not fully rated yet or incomplete)")
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps({"built": datetime.date.today().isoformat(), "studied": len(lists), "tags": tags,
                               "problems": pool, "templates": templates}, ensure_ascii=False, separators=(",", ":")))


if __name__ == "__main__":
    a = argparse.ArgumentParser()
    a.add_argument("--no-fetch", action="store_true", help="rebuild without fetching new standings")
    a = a.parse_args()
    rounds = json.loads(ROUNDS.read_text()) if ROUNDS.exists() else {}
    if a.no_fetch:
        contests = [c for c in api("contest.list") if c["phase"] == "FINISHED"]
        problems = api("problemset.problems")["problems"]
    else:
        contests, problems = fetch(rounds)
    build(contests, problems, rounds)
