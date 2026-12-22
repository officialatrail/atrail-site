"""
Fresh company headlines for the Terminal's News tab (public/terminal-app/news/<TICKER>.json).

Runs every 3 hours in .github/workflows/terminal-news.yml. Source: Google News RSS search, filtered so a
headline must name the company or its ticker. Each run covers the largest companies plus a rotating
slice of the rest, so every company is refreshed at least once a day.

    python terminal/build_news.py --top 400 --slice 600
"""
import argparse
import datetime as dt
import email.utils
import json
import os
import re
import time
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET

HERE = os.path.dirname(os.path.abspath(__file__))
APP = os.path.normpath(os.path.join(HERE, "..", "public", "terminal-app"))
NEWS = os.path.join(APP, "news")
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"

GENERIC = {"advanced", "american", "general", "international", "united", "first", "national", "global", "bank",
           "energy", "capital", "financial", "group", "the", "new", "applied", "digital", "data", "health", "royal",
           "southern", "western", "eastern", "northern", "pacific", "atlantic", "texas", "realty", "trust", "micro"}
JUNK = ("stock price, news, quote", "price, news, quote & history", "stock quote", "option chain", "stock forecast", "stock news today", "price forecast")


def short_name(name):
    n = re.sub(r"[,.]|/[A-Za-z]+/?$", " ", name or "")
    n = re.sub(r"\b(inc|incorporated|corp|corporation|co|company|holdings?|ltd|limited|plc|class [a-c]|the|n\.?v|s\.?a|lp|llc|group|com)\b",
               " ", n, flags=re.I)
    return re.sub(r"\s+", " ", n).strip()


def name_keys(ticker, name):
    """Case-sensitive keys, so 'apple' the fruit or 'meta' the word don't count as company news."""
    keys = {ticker} if len(ticker) >= 3 else set()
    s = short_name(name)
    if s:
        first = s.split()[0]
        words = [s, first] if (len(first) >= 4 and first.lower() not in GENERIC) else [s]
        for w in words:
            keys |= {w, w.title(), w.upper()}
    return keys


def fetch(ticker, name):
    q = f'"{short_name(name)}" OR "{ticker}" stock' if len(ticker) >= 3 else f'"{short_name(name)}"'
    url = "https://news.google.com/rss/search?" + urllib.parse.urlencode({"q": q + " when:14d", "hl": "en-US", "gl": "US", "ceid": "US:en"})
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=30) as r:
        root = ET.fromstring(r.read())
    keys = name_keys(ticker, name)
    out, seen = [], set()
    for it in root.iter("item"):
        title = (it.findtext("title") or "").strip()
        src = it.find("source")
        source = src.text if src is not None and src.text else "Google News"
        if title.endswith(" - " + source):
            title = title[: -len(" - " + source)]
        low = title.lower()
        if any(j in low for j in JUNK) or re.search(r"\b\d+(\.\d+)? (put|call)\b", low):
            continue
        if not any(re.search(rf"(?<![A-Za-z0-9]){re.escape(k)}(?![A-Za-z0-9])", title) for k in keys):
            continue
        k = low[:80]
        if k in seen:
            continue
        seen.add(k)
        try:
            date = email.utils.parsedate_to_datetime(it.findtext("pubDate") or "").astimezone(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        except Exception:
            date = ""
        out.append({"title": title, "url": it.findtext("link"), "source": source, "date": date})
    out.sort(key=lambda x: x["date"], reverse=True)
    return out[:30]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--top", type=int, default=400, help="largest companies refreshed every run")
    ap.add_argument("--slice", type=int, default=600, help="other companies refreshed per run, in rotation")
    ap.add_argument("--budget", type=float, default=40 * 60)
    a = ap.parse_args()
    cos = json.load(open(os.path.join(APP, "data", "companies.json"), encoding="utf-8"))
    os.makedirs(NEWS, exist_ok=True)
    rest = cos[a.top:]
    turn = int(time.time() // (3 * 3600))
    start = (turn * a.slice) % max(1, len(rest)) if rest else 0
    batch = cos[: a.top] + (rest[start:start + a.slice] + rest[: max(0, start + a.slice - len(rest))] if rest else [])
    t0, ok, fail, streak = time.time(), 0, 0, 0
    for c in batch:
        if time.time() - t0 > a.budget:
            break
        try:
            items = fetch(c["ticker"], c["name"])
            with open(os.path.join(NEWS, f"{c['ticker']}.json"), "w", encoding="utf-8") as f:
                json.dump({"updated": time.time(), "items": items}, f, separators=(",", ":"))
            ok += 1
            streak = 0
        except Exception as e:
            fail += 1
            streak += 1
            print(f"  ! {c['ticker']}: {e}", flush=True)
            if streak >= 15:           # being rate-limited: stop and keep what we have
                print("  too many errors in a row, stopping", flush=True)
                break
            time.sleep(30 if "429" in str(e) else 5)   # 429 = slow down
        time.sleep(1.2)
    print(f"news: {ok} companies updated, {fail} failed, {time.time() - t0:.0f}s", flush=True)


if __name__ == "__main__":
    main()
