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


def fresh(rel, hours):
    p = os.path.join(OUT, rel)
    return os.path.exists(p) and time.time() - os.path.getmtime(p) < hours * 3600


def company(info):
    cik10 = f"{info['cik']:010d}"
    sub = json.loads(get(f"https://data.sec.gov/submissions/CIK{cik10}.json"))
    facts = json.loads(get(f"https://data.sec.gov/api/xbrl/companyfacts/CIK{cik10}.json"))
    std = sec_std.standardise(facts.get("facts", {}), sub.get("fiscalYearEnd"))
    if not std["periods"]["annual"]:
        return None      # foreign filers (20-F) and shells have no 10-K financials
    rec = sub.get("filings", {}).get("recent", {})
    filings = []
    for i in range(len(rec.get("form", []))):
        form = rec["form"][i]
        if form not in FORMS:
            continue
        accn = rec["accessionNumber"][i].replace("-", "")
        filings.append({
            "form": form, "date": rec["filingDate"][i], "reportDate": rec["reportDate"][i],
            "items": (rec.get("items") or [""] * 9999)[i], "desc": (rec.get("primaryDocDescription") or [""] * 9999)[i],
            "url": f"https://www.sec.gov/Archives/edgar/data/{info['cik']}/{accn}/{rec['primaryDocument'][i]}",
        })
        if len(filings) >= 150:
            break
    return {
        "meta": {
            "ticker": info["ticker"], "cik": info["cik"], "name": sub.get("name") or info["name"],
            "sic": sub.get("sic"), "sicDescription": sub.get("sicDescription"),
            "fiscalYearEnd": sub.get("fiscalYearEnd"), "exchanges": sub.get("exchanges"),
            "stateOfIncorporation": sub.get("stateOfIncorporation"), "website": sub.get("website"),
            "category": sub.get("category"), "latestShares": std["latestShares"], "splits": std["splits"],
            "edgar": f"https://www.sec.gov/edgar/browse/?CIK={info['cik']}", "updated": time.time(),
        },
        "periods": std["periods"], "data": std["data"], "filings": filings,
    }


def _num(v):
    if v is None:
        return ""
    if isinstance(v, float) and v.is_integer() and abs(v) < 1e15:
        return str(int(v))
    return repr(round(v, 6)) if isinstance(v, float) else str(v)


XL_PERIODS = {"annual": 20, "quarterly": 20, "ttm": 20}   # keeps each file well under Excel's 32,767-character WEBSERVICE limit


def write_xl(co):
    """data/xl/<T>/<statement>-<freq>.csv: what the one-cell Excel formula downloads.
    Row 1 = Code, Item, periods (oldest -> newest); full figures in USD, per-share in $, ratios as decimals."""
    t = co["meta"]["ticker"]
    for freq, n in XL_PERIODS.items():
        periods = co["periods"][freq][-n:]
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
    # latest TTM period that has revenue (a company's newest quarter can be missing a line)
    tp = next((p for p in reversed(ps) if (T.get("Revenue") or {}).get(p) is not None), ps[-1] if ps else None)
    g = lambda i: (T.get(i) or {}).get(tp) if tp else None
    m = co["meta"]
    return {"ticker": m["ticker"], "cik": m["cik"], "name": m["name"], "sic": m["sic"], "sicDescription": m["sicDescription"],
            "ttm": tp, "revenue": g("Revenue"), "netIncome": g("NetIncome"), "netMargin": g("NetMargin"),
            "fcf": g("FCF"), "aliases": []}


def build_companies(n, max_age):
    raw = json.loads(get("https://www.sec.gov/files/company_tickers.json"))
    rows = [{"ticker": v["ticker"].upper(), "cik": int(v["cik_str"]), "name": v["title"]} for v in raw.values()]
    by_cik = {}
    for r in rows:                     # SEC orders this file roughly by market value: first ticker per company wins
        by_cik.setdefault(r["cik"], []).append(r["ticker"])
    out, seen, failed = [], set(), 0
    for r in rows:
        if len(out) >= n:
            break
        if r["cik"] in seen:
            continue
        seen.add(r["cik"])
        rel = f"co/{r['ticker']}.json"
        try:
            if fresh(rel, max_age):
                with open(os.path.join(OUT, rel), encoding="utf-8") as f:
                    co = json.load(f)
            else:
                co = company(r)
                if not co:
                    continue
                write(rel, co)
                print(f"  {len(out) + 1:>4} {r['ticker']:<6} {len(co['periods']['annual'])}y {len(co['periods']['quarterly'])}q", flush=True)
        except Exception as e:
            failed += 1
            print(f"  ! {r['ticker']}: {e}", flush=True)
            continue
        write_xl(co)
        s = summary(co)
        s["aliases"] = [t for t in by_cik[r["cik"]] if t != r["ticker"]]
        s["logo"] = fetch_logo(r["ticker"])
        out.append(s)
    # drop company files that fell out of the list
    keep = {c["ticker"] for c in out}
    codir = os.path.join(OUT, "co")
    for fn in os.listdir(codir):
        if fn.endswith(".json") and fn[:-5] not in keep:
            os.remove(os.path.join(codir, fn))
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
    ap.add_argument("--n", type=int, default=int(os.environ.get("TERMINAL_N", 300)))
    ap.add_argument("--max-age", type=float, default=20, help="hours before a cached file is fetched again")
    a = ap.parse_args()
    os.makedirs(os.path.join(OUT, "co"), exist_ok=True)
    t0 = time.time()
    write("layout.json", {"items": sec_std.layout(), "macro": [{**m, "public": True} for m in MACRO], "valuationItems": []})
    print("macro…", flush=True)
    tiles = build_macro(a.max_age)
    print(f"companies (top {a.n})…", flush=True)
    cos, failed = build_companies(a.n, a.max_age)
    write("status.json", {"last": {"ts": time.time()}, "refreshHours": 24, "companies": len(cos), "macro": len(tiles)})
    print(f"done: {len(cos)} companies ({failed} failed), {len(tiles)} macro series in {time.time() - t0:.0f}s", flush=True)
    if len(cos) < min(a.n, 20) * 0.5:
        sys.exit("too few companies built; is SEC blocking the user agent?")


if __name__ == "__main__":
    main()
