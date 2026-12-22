"""
Builds the data files for the Terminal tab on atrail.online (public/terminal-app/data/).

GitHub Pages can only serve files, so instead of the local Ledger Terminal's Python server
this script runs once a day (GitHub Actions, see .github/workflows/deploy.yml) and writes:

    data/layout.json          statement line items (from sec_std.py)
    data/companies.json       every covered company: ticker, name, SIC, headline TTM numbers
    data/co/<TICKER>.json     standardised financials + filings for one company
    data/macro.json           macro tiles (latest value + 1-year sparkline)
    data/macro/<ID>.json      full history of one macro series
    data/status.json          when the data was built

Sources: SEC EDGAR and FRED only (public domain). Yahoo prices/news are NOT republished.

    python terminal/build_data.py               # 300 largest companies
    python terminal/build_data.py --n 20        # quick local test
"""
import argparse
import csv
import datetime as dt
import gzip
import io
import json
import os
import sys
import time
import urllib.error
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import sec_std  # noqa: E402

# Served at /terminal-app/ (a folder named "terminal" would clash with the site's /terminal page on GitHub Pages)
OUT = os.path.normpath(os.path.join(HERE, "..", "public", "terminal-app", "data"))
# The SEC asks every program to identify itself with a name and a contact address.
UA = (os.environ.get("SEC_USER_AGENT") or "").replace("﻿", "").strip() or "Atrail Terminal (atrail.online) research"

# Public-domain FRED series only (VIX, S&P 500 and the mortgage rate are copyrighted, so they are left out).
MACRO = [
    dict(id="BRENT", fred="DCOILBRENTEU", label="Brent crude oil", unit="$/bbl", cat="Energy"),
    dict(id="WTI", fred="DCOILWTICO", label="WTI crude oil", unit="$/bbl", cat="Energy"),
    dict(id="NATGAS", fred="DHHNGSP", label="Henry Hub natural gas", unit="$/MMBtu", cat="Energy"),
    dict(id="UST3M", fred="DGS3MO", label="3-month Treasury yield", unit="%", cat="Rates"),
    dict(id="UST2Y", fred="DGS2", label="2-year Treasury yield", unit="%", cat="Rates"),
    dict(id="UST10Y", fred="DGS10", label="10-year Treasury yield (risk-free rate)", unit="%", cat="Rates"),
    dict(id="UST30Y", fred="DGS30", label="30-year Treasury yield", unit="%", cat="Rates"),
    dict(id="FEDFUNDS", fred="DFF", label="Fed funds effective rate", unit="%", cat="Rates"),
    dict(id="BREAKEVEN10Y", fred="T10YIE", label="10-year breakeven inflation", unit="%", cat="Rates"),
    dict(id="CPI", fred="CPIAUCSL", label="CPI (all items, index)", unit="index", cat="Economy"),
    dict(id="CORECPI", fred="CPILFESL", label="Core CPI (index)", unit="index", cat="Economy"),
    dict(id="UNRATE", fred="UNRATE", label="Unemployment rate", unit="%", cat="Economy"),
    dict(id="PAYROLLS", fred="PAYEMS", label="Non-farm payrolls", unit="thousands", cat="Economy"),
    dict(id="GDP", fred="GDP", label="Nominal GDP (annualised)", unit="$bn", cat="Economy"),
    dict(id="REALGDP", fred="GDPC1", label="Real GDP (chained 2017 $)", unit="$bn", cat="Economy"),
    dict(id="RETAIL", fred="RSAFS", label="Retail sales", unit="$m", cat="Economy"),
    dict(id="EURUSD", fred="DEXUSEU", label="EUR / USD", unit="$ per €", cat="FX"),
    dict(id="GBPUSD", fred="DEXUSUK", label="GBP / USD", unit="$ per £", cat="FX"),
    dict(id="USDJPY", fred="DEXJPUS", label="USD / JPY", unit="¥ per $", cat="FX"),
    dict(id="USDCNY", fred="DEXCHUS", label="USD / CNY", unit="¥ per $", cat="FX"),
    dict(id="DOLLAR", fred="DTWEXBGS", label="Broad US dollar index", unit="index", cat="FX"),
    dict(id="COPPER", fred="PCOPPUSDM", label="Copper", unit="$/tonne", cat="Commodities"),
    dict(id="ALUMINUM", fred="PALUMUSDM", label="Aluminum", unit="$/tonne", cat="Commodities"),
    dict(id="WHEAT", fred="PWHEAMTUSDM", label="Wheat", unit="$/tonne", cat="Commodities"),
]
FORMS = ("10-K", "10-Q", "8-K", "10-K/A", "10-Q/A", "DEF 14A", "S-1", "20-F", "6-K", "4", "SC 13G", "SC 13D")

_last = [0.0]


def get(url, sec=True, tries=4):
    for k in range(tries):
        if sec:   # SEC allows 10 requests/second; stay well under it
            wait = 0.15 - (time.time() - _last[0])
            if wait > 0:
                time.sleep(wait)
            _last[0] = time.time()
        req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Encoding": "gzip"} if sec else {})
        try:
            with urllib.request.urlopen(req, timeout=90) as r:
                b = r.read()
                if r.headers.get("Content-Encoding") == "gzip":
                    b = gzip.decompress(b)
                return b
        except urllib.error.HTTPError as e:
            if e.code == 404:
                raise
            if k == tries - 1:
                raise
        except Exception:
            if k == tries - 1:
                raise
        time.sleep(2 + 3 * k)


def write(rel, obj):
    p = os.path.join(OUT, rel)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p, "w", encoding="utf-8") as f:
        json.dump(obj, f, separators=(",", ":"), default=str)


def co_path(t):
    return os.path.join(OUT, "co", f"{t}.json.gz")


def read_co(t):
    """Company files are stored gzip-compressed (the browser unpacks them); older plain .json is still read."""
    for p, op in ((co_path(t), gzip.open), (os.path.join(OUT, "co", f"{t}.json"), open)):
        if os.path.exists(p):
            try:
                with op(p, "rt", encoding="utf-8") as f:
                    return json.load(f)
            except Exception:
                return None
    return None


def write_co(t, co):
    with gzip.open(co_path(t), "wt", encoding="utf-8", compresslevel=9) as f:
        json.dump(co, f, separators=(",", ":"), default=str)
    old = os.path.join(OUT, "co", f"{t}.json")
    if os.path.exists(old):
        os.remove(old)


def fresh(rel, hours):
    p = os.path.join(OUT, rel)
    return os.path.exists(p) and time.time() - os.path.getmtime(p) < hours * 3600


KEEP = {"annual": 25, "quarterly": 40, "ttm": 40}   # periods kept per company: keeps the whole site under GitHub Pages' 1 GB


def _trim(std):
    for freq, n in KEEP.items():
        keep = std["periods"][freq][-n:]
        std["periods"][freq] = keep
        ks = set(keep)
        std["data"][freq] = {i: {p: (round(v, 6) if isinstance(v, float) and not v.is_integer() else v)
                                 for p, v in vals.items() if p in ks}
                             for i, vals in std["data"][freq].items()}
        std["data"][freq] = {i: v for i, v in std["data"][freq].items() if v}
    return std


def latest_financial_filing(sub):
    rec = sub.get("filings", {}).get("recent", {})
    for i, f in enumerate(rec.get("form", [])):
        if f in sec_std.FORMS:
            return rec["accessionNumber"][i]
    return None


CO_VERSION = 2   # bump to rebuild every company file once (e.g. after a sec_std fix)


def company(info, existing=None, skip=None):
    """Returns (co, status). status: 'new' | 'same' (no new 10-K/10-Q/20-F since last time) | 'none' (no usable financials)."""
    cik10 = f"{info['cik']:010d}"
    sub = json.loads(get(f"https://data.sec.gov/submissions/CIK{cik10}.json"))
    accn = latest_financial_filing(sub)
    if not accn:
        return None, "none"
    m = (existing or {}).get("meta", {})
    if m.get("lastAccn") == accn and m.get("v") == CO_VERSION:
        return existing, "same"
    if skip is not None and skip.get(info["ticker"]) == accn:
        return None, "none"          # checked before: no usable financials, and nothing new filed since
    try:
        facts = json.loads(get(f"https://data.sec.gov/api/xbrl/companyfacts/CIK{cik10}.json"))
    except urllib.error.HTTPError as e:
        if e.code == 404:            # no machine-readable (XBRL) financials at SEC
            if skip is not None:
                skip[info["ticker"]] = accn
            return None, "none"
        raise
    std = sec_std.standardise(facts.get("facts", {}), sub.get("fiscalYearEnd"))
    if not std["periods"]["annual"]:
        if skip is not None:
            skip[info["ticker"]] = accn   # e.g. foreign filers that report in IFRS, shells
        return None, "none"
    std = _trim(std)
    rec = sub.get("filings", {}).get("recent", {})
    filings = []
    for i in range(len(rec.get("form", []))):
        form = rec["form"][i]
        if form not in FORMS:
            continue
        f_accn = rec["accessionNumber"][i].replace("-", "")
        filings.append({
            "form": form, "date": rec["filingDate"][i], "reportDate": rec["reportDate"][i],
            "items": (rec.get("items") or [""] * 9999)[i], "desc": (rec.get("primaryDocDescription") or [""] * 9999)[i],
            "url": f"https://www.sec.gov/Archives/edgar/data/{info['cik']}/{f_accn}/{rec['primaryDocument'][i]}",
        })
        if len(filings) >= 60:
            break
    return {
        "meta": {
            "ticker": info["ticker"], "cik": info["cik"], "name": sub.get("name") or info["name"],
            "sic": sub.get("sic"), "sicDescription": sub.get("sicDescription"),
            "fiscalYearEnd": sub.get("fiscalYearEnd"), "exchanges": sub.get("exchanges"),
            "stateOfIncorporation": sub.get("stateOfIncorporation"), "website": sub.get("website"),
            "category": sub.get("category"), "latestShares": std["latestShares"], "splits": std["splits"],
            "edgar": f"https://www.sec.gov/edgar/browse/?CIK={info['cik']}", "updated": time.time(),
            "lastAccn": accn, "annualOnly": not std["periods"]["quarterly"],
            "currency": std["currency"], "accounting": std["accounting"], "v": CO_VERSION,
        },
        "periods": std["periods"], "data": std["data"], "filings": filings,
    }, "new"


def _num(v):
    if v is None:
        return ""
    if isinstance(v, float) and v.is_integer() and abs(v) < 1e15:
        return str(int(v))
    return repr(round(v, 6)) if isinstance(v, float) else str(v)


XL_PERIODS = {"annual": 20, "quarterly": 12, "ttm": 12}   # keeps each file well under Excel's 32,767-character WEBSERVICE limit


def write_xl(co):
    """data/xl/<T>/<statement>-<freq>.csv: what the one-cell Excel formula downloads.
    Row 1 = Code, Item, periods (oldest -> newest); full figures in USD, per-share in $, ratios as decimals."""
    t = co["meta"]["ticker"]
    for freq, n in XL_PERIODS.items():
        periods = co["periods"][freq][-n:]
        if not periods:
            continue
        D = co["data"][freq]
        for st in ("income", "balance", "cashflow", "ratios"):
            rows = [["Code", "Item"] + periods]
            for it in sec_std.ITEMS:
                if it["st"] != st:
                    continue
                vals = D.get(it["id"]) or {}
                if not any(vals.get(p) is not None for p in periods):
                    continue
                label = it["label"].replace(",", "").replace("\n", " ")
                rows.append([it["id"], label] + [_num(vals.get(p)) for p in periods])
            p = os.path.join(OUT, "xl", t, f"{st}-{freq}.csv")
            os.makedirs(os.path.dirname(p), exist_ok=True)
            with open(p, "w", encoding="utf-8", newline="") as f:
                f.write("\n".join(",".join(r) for r in rows))


def fetch_logo(ticker):
    """Company logo saved as data/logos/<TICKER>.png (downloaded once, then kept). Returns True if present."""
    p = os.path.join(OUT, "logos", f"{ticker}.png")
    if os.path.exists(p) and os.path.getsize(p) > 200:
        return True
    os.makedirs(os.path.dirname(p), exist_ok=True)
    try:
        req = urllib.request.Request(f"https://financialmodelingprep.com/image-stock/{ticker}.png",
                                     headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req, timeout=30) as r:
            b = r.read()
            if r.headers.get("Content-Type", "").startswith("image/") and len(b) > 200:
                with open(p, "wb") as f:
                    f.write(b)
                return True
    except Exception:
        pass
    return False


def summary(co):
    T, ps = co["data"]["ttm"], co["periods"]["ttm"]
    if not ps:   # annual-only filers (20-F): use the latest fiscal year
        T, ps = co["data"]["annual"], co["periods"]["annual"]
    # latest TTM period that has revenue (a company's newest quarter can be missing a line)
    tp = next((p for p in reversed(ps) if (T.get("Revenue") or {}).get(p) is not None), ps[-1] if ps else None)
    g = lambda i: (T.get(i) or {}).get(tp) if tp else None
    m = co["meta"]
    return {"ticker": m["ticker"], "cik": m["cik"], "name": m["name"], "sic": m["sic"], "sicDescription": m["sicDescription"],
            "ttm": tp, "currency": m.get("currency", "USD"), "revenue": g("Revenue"), "netIncome": g("NetIncome"), "netMargin": g("NetMargin"),
            "fcf": g("FCF"), "aliases": []}


DATA_LIMIT = 800e6   # bytes for public/terminal-app (the rest of the site is small)
SKIP_VERSION = 2   # bump when sec_std learns to read more filers, so skipped companies are retried
ALWAYS = ["FVRR", "UPWK", "ETSY", "SHOP", "SPOT", "SE", "MELI", "BABA", "TSM", "ASML", "NVO", "SONY", "TM", "HDB", "INFY"]


def build_companies(n, max_age, budget):
    """Covers the n largest SEC filers (plus ALWAYS). Each company is re-downloaded only when it has
    filed a new 10-K / 10-Q / 20-F since the last run, or when its file is older than max_age hours
    and has never been checked. After `budget` seconds no more downloads start; existing files are kept."""
    raw = json.loads(get("https://www.sec.gov/files/company_tickers.json"))
    rows = [{"ticker": v["ticker"].upper(), "cik": int(v["cik_str"]), "name": v["title"]} for v in raw.values()]
    by_cik = {}
    for r in rows:                     # SEC orders this file roughly by market value: first ticker per company wins
        by_cik.setdefault(r["cik"], []).append(r["ticker"])
    first = {}
    for r in rows:
        first.setdefault(r["cik"], r)
    ranked = list(first.values())
    extra = [first[r["cik"]] for t in ALWAYS for r in rows if r["ticker"] == t and r["cik"] in first]
    wanted, seen = [], set()
    for r in ranked[:n] + extra:
        if r["cik"] not in seen:
            seen.add(r["cik"]); wanted.append(r)

    skip_path = os.path.join(OUT, "skip.json")
    skip = json.load(open(skip_path, encoding="utf-8")) if os.path.exists(skip_path) else {}
    if skip.get("_v") != SKIP_VERSION:  # reading rules changed (IFRS, other currencies): try every skipped company again
        skip = {"_v": SKIP_VERSION}
    deadline = time.time() + budget
    out, failed, stats = [], 0, {"new": 0, "same": 0, "none": 0, "kept": 0}
    for k, r in enumerate(wanted):
        t = r["ticker"]
        if max_age >= 1000 and t in skip:
            continue               # quick (deploy) mode: known to have no usable financials
        existing = read_co(t)
        p = co_path(t)
        is_fresh = os.path.exists(p) and time.time() - os.path.getmtime(p) < max_age * 3600
        try:
            if time.time() > deadline or (existing and is_fresh):
                co, st = existing, "kept"
                if not co:
                    continue
            else:
                co, st = company(r, existing, skip)
            stats[st] += 1
            if not co:
                continue
            if st == "new":
                write_co(t, co)
                write_xl(co)
                print(f"  {k + 1:>5} {t:<6} {len(co['periods']['annual'])}y {len(co['periods']['quarterly'])}q {co['meta'].get('currency', '')}", flush=True)
            else:
                if not os.path.exists(p):
                    write_co(t, co)      # convert an older plain .json file
                elif st == "same":
                    os.utime(p)          # checked today: nothing new filed
                if not os.path.exists(os.path.join(OUT, "xl", t, "income-annual.csv")):
                    write_xl(co)
        except Exception as e:
            failed += 1
            print(f"  ! {r['ticker']}: {e}", flush=True)
            if not existing:
                continue
            co = existing
        s = summary(co)
        s["aliases"] = [t for t in by_cik[r["cik"]] if t != r["ticker"]]
        s["logo"] = fetch_logo(r["ticker"]) if time.time() < deadline + 600 else os.path.exists(os.path.join(OUT, "logos", f"{r['ticker']}.png"))
        out.append(s)
        if (k + 1) % 250 == 0:
            print(f"  … {k + 1}/{len(wanted)} checked, {len(out)} covered, {stats}", flush=True)
    with open(skip_path, "w", encoding="utf-8") as f:
        json.dump(skip, f)
    print(f"  stats: {stats}", flush=True)
    # drop company files that fell out of the list
    keep = {c["ticker"] for c in out}
    codir = os.path.join(OUT, "co")
    for fn in os.listdir(codir):
        if fn.split(".")[0] not in keep:
            os.remove(os.path.join(codir, fn))
    import shutil
    xldir = os.path.join(OUT, "xl")
    if os.path.isdir(xldir):
        for d in os.listdir(xldir):
            if d not in keep:
                shutil.rmtree(os.path.join(xldir, d), ignore_errors=True)
    # GitHub Pages allows 1 GB for the whole site. If the data gets close, drop the Excel formula files
    # of the smallest companies first (their statements still show and copy normally).
    def size(path):
        return sum(os.path.getsize(os.path.join(dp, f)) for dp, _, fs in os.walk(path) for f in fs)
    total = size(os.path.join(OUT, ".."))
    print(f"  terminal size: {total / 1e6:.0f} MB", flush=True)
    for s in reversed(out):
        if total <= DATA_LIMIT:
            break
        d = os.path.join(OUT, "xl", s["ticker"])
        if os.path.isdir(d):
            total -= size(d)
            shutil.rmtree(d, ignore_errors=True)
    for s in out:
        s["xl"] = os.path.exists(os.path.join(OUT, "xl", s["ticker"], "income-annual.csv"))
    write("companies.json", out)
    return out, failed


def build_macro(max_age):
    tiles = []
    since = (dt.date.today() - dt.timedelta(days=800)).isoformat()
    for m in MACRO:
        rel = f"macro/{m['id']}.json"
        rows = None
        if fresh(rel, max_age):
            with open(os.path.join(OUT, rel), encoding="utf-8") as f:
                rows = json.load(f)["rows"]
        else:
            try:
                text = get(f"https://fred.stlouisfed.org/graph/fredgraph.csv?id={m['fred']}", sec=False).decode("utf-8")
                rows = []
                for row in csv.reader(io.StringIO(text)):
                    if len(row) >= 2 and row[0][:1].isdigit():
                        try:
                            rows.append([row[0], float(row[1])])
                        except ValueError:
                            pass
                write(rel, {**m, "public": True, "rows": rows})
            except Exception as e:
                print(f"  ! FRED {m['id']}: {e}", flush=True)
                continue
        recent = [r for r in rows if r[0] >= since]
        tiles.append({**m, "public": True, "last": rows[-1] if rows else None, "spark": recent[-260:]})
    write("macro.json", tiles)
    return tiles


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--n", type=int, default=int(os.environ.get("TERMINAL_N", 100000)), help="how many SEC filers to cover (default: all)")
    ap.add_argument("--max-age", type=float, default=20, help="hours before a company is checked for new filings again")
    ap.add_argument("--budget", type=float, default=5 * 3600, help="seconds of downloading before stopping (existing files are kept)")
    a = ap.parse_args()
    os.makedirs(os.path.join(OUT, "co"), exist_ok=True)
    t0 = time.time()
    write("layout.json", {"items": sec_std.layout(), "macro": [{**m, "public": True} for m in MACRO], "valuationItems": []})
    print("macro…", flush=True)
    tiles = build_macro(a.max_age)
    print(f"companies (top {a.n})…", flush=True)
    cos, failed = build_companies(a.n, a.max_age, a.budget)
    write("status.json", {"last": {"ts": time.time()}, "refreshHours": 24, "companies": len(cos), "macro": len(tiles)})
    print(f"done: {len(cos)} companies ({failed} failed), {len(tiles)} macro series in {time.time() - t0:.0f}s", flush=True)
    if len(cos) < min(a.n, 20) * 0.5:
        sys.exit("too few companies built; is SEC blocking the user agent?")


if __name__ == "__main__":
    main()
