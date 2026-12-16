#!/usr/bin/env python3
"""Capture Ontario's published permit sources and annual water-taking reports."""
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation
from hashlib import sha256
from io import BytesIO
import gzip
import json
from pathlib import Path
import re
import shutil
from tempfile import TemporaryDirectory
import unicodedata
from urllib.parse import urlparse
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]
API = "https://data.ontario.ca/api/3/action/package_show?id="
PERMITS = "permit-to-take-water"
ANNUAL = "water-taking"
PERMIT_FIELDS = ["number","sid","source","holder","municipality","category","purpose","water","limit","days","issued","renewed","expiry","ended","active"]
REPORT_FIELDS = ["year","number","sid","source","category","purpose","water","amount","status"]
PERMIT_COLUMNS = ["PermitNo","SourceID","ClientName","P_Municip","PurposeCat","SPurpose","SurfGrnd","MaxL_Day","Days_Year","IssuedDate","RenewDate","ExpiryDate","Permit_End","ACTIVE"]
REPORT_COLUMNS = ["Permit Number","Source ID","Source Name","Purpose Category","Specific Purpose","Surface or Ground Water","Source Taking Amount (Litres)"]


def text(value):
    return "" if value is None else str(value).strip()


def normal(value):
    return " ".join(unicodedata.normalize("NFKC",text(value)).casefold().split())


def date_field(value):
    if value in (None, ""):
        return ""
    if isinstance(value, datetime):
        return value.date().isoformat()
    if isinstance(value, date):
        return value.isoformat()
    if isinstance(value, (float,int)) and 1 <= value < 100000:
        return (date(1899,12,30)+timedelta(days=int(value))).isoformat()
    return date.fromisoformat(text(value)).isoformat()


def amount(value, report=False):
    word=text(value)
    if not word or word.upper() in ("NA","NR"):
        return word.upper() if report else None
    try:
        n=Decimal(word)
    except InvalidOperation:
        raise ValueError("Unknown source amount "+word) from None
    if not n.is_finite() or n < 0:
        raise ValueError("Invalid negative or non-finite source quantity")
    return int(n) if n==n.to_integral_value() else float(n)


def permit(r):
    match=re.fullmatch(r"Src\s*(\d+)\s*-\s*(.+)",text(r["SourceID"]),re.I|re.S)
    sid,name=(str(int(match[1])),match[2].strip()) if match else ("",text(r["SourceID"]))
    return dict(zip(PERMIT_FIELDS,[
        text(r["PermitNo"]),sid,name,text(r["ClientName"]),text(r["P_Municip"]),
        text(r["PurposeCat"]),text(r["SPurpose"]),text(r["SurfGrnd"]),amount(r["MaxL_Day"]),
        amount(r["Days_Year"]),date_field(r["IssuedDate"]),date_field(r["RenewDate"]),date_field(r["ExpiryDate"]),
        date_field(r["Permit_End"]),text(r["ACTIVE"])
    ]))


def report(r, year):
    if int(r.get("Reporting Year") or r.get("Year"))!=year:
        raise ValueError("Observation year differs from resource label")
    raw=text(r["Source ID"])
    sid=str(int(raw)) if raw.isdigit() else raw
    return dict(zip(REPORT_FIELDS,[
        year,text(r["Permit Number"]),sid,text(r["Source Name"]),text(r["Purpose Category"]),
        text(r["Specific Purpose"]),text(r["Surface or Ground Water"]),amount(r["Source Taking Amount (Litres)"],True),""
    ]))


def match_report(r, permits, by_key, repeated):
    key=(normal(r["number"]),r["sid"])
    if repeated or not key[1].isdigit():
        return None,"ambiguous-source"
    ids=by_key.get(key,[])
    if not ids:
        return None,"no-permit-source"
    if len(ids)>1:
        return None,"ambiguous-source"
    p=permits[ids[0]]
    if not normal(r["source"]) or normal(p["source"])!=normal(r["source"]):
        return None,"source-name-differs"
    # Annual totals have no daily timestamps. A partial-year overlap is ambiguous.
    first=max(p["issued"],p["renewed"])
    ends=[d for d in (p["expiry"],p["ended"]) if d]
    if not p["issued"] or not ends:
        return None,"term-unknown"
    end=min(ends)
    a,b=f'{r["year"]}-01-01',f'{r["year"]}-12-31'
    if first>end:
        return None,"term-unknown"
    if first>b or end<a:
        return None,"outside-term"
    if first>a or end<b:
        return None,"partial-year"
    return ids[0],"matched"


def fetch(url):
    with urlopen(Request(url,headers={"User-Agent":"CoolCode Ontario water data collector"}),timeout=70) as res:
        if res.status!=200:
            raise ValueError(f"Source returned HTTP {res.status}")
        body=res.read(80_000_001)
        if len(body)>80_000_000:
            raise ValueError("Source workbook exceeds the collection bound")
        return body


def resources(fetcher, config):
    chosen=[]
    for package in (PERMITS,ANNUAL):
        record=json.loads(fetcher(API+package))["result"]
        if record["license_id"]!="OGL-ON" and "open government licence" not in normal(record["license_title"]):
            raise ValueError(f"Unexpected licence for {package}")
        for item in record["resources"]:
            name,url=item["name"].strip(),item["url"]
            annual=re.fullmatch(r"(\d{4}) Annual Water Taking",name,re.I)
            if package==PERMITS:
                if name!="Data" or not url.lower().endswith(".xlsx"):continue
                year=None
            elif annual:
                year=int(annual[1])
                if config["reportYears"]!="all" and year not in config["reportYears"]:continue
            else:continue
            u=urlparse(url)
            if u.scheme!="https" or u.netloc!="files.ontario.ca" or not u.path.lower().endswith(".xlsx"):
                raise ValueError("Unexpected official workbook URL")
            chosen.append({"package":package,"year":year,"resource":item["id"],"url":url,
                           "file":u.path.rsplit("/",1)[-1],"license":record["license_title"]})
    keys=[i["year"] for i in chosen]
    if keys.count(None)!=1 or len(set(keys))!=len(keys) or len(keys)<2:
        raise ValueError("Expected one permit workbook and unique annual resources")
    if config["reportYears"]!="all" and set(config["reportYears"])!=set(keys)-{None}:
        raise ValueError("Requested reporting year is missing")
    return sorted(chosen,key=lambda row:row["year"] or 0)


def grid_values(row):
    # Compare published UTM numbers in memory only. Never serialize these values.
    try:
        triple=tuple(Decimal(text(v)) for v in (
            row.get("UTMZone",row.get("UTM Zone")),row.get("Easting"),row.get("Northing")))
    except InvalidOperation:
        return None
    return triple if all(v.is_finite() and v>0 for v in triple) else None


def location_flags(items):
    # A match already requires a unique permit and source within the reporting year.
    flags={}
    for p,reports in items:
        if p is None:continue
        for r in reports:
            a,b=p.get("_grid"),r.get("_grid")
            if a and b and a==b:continue
            key=json.dumps([r["number"],r["sid"],r["year"]],ensure_ascii=False,separators=(",",":"))
            flags[key]="different" if a and b else "unavailable"
    return flags


def records(raw, src):
    from openpyxl import load_workbook
    workbook=load_workbook(BytesIO(raw),read_only=True,data_only=True)
    try:
        is_permit=src["year"] is None
        sheet=workbook["Permits to Take Water"] if is_permit else workbook.worksheets[0]
        rows=iter(sheet.values)
        headers=[text(v) for v in next(rows)]
        needed=PERMIT_COLUMNS if is_permit else REPORT_COLUMNS
        if not set(needed).issubset(headers) or (not is_permit and not {"Reporting Year","Year"}.intersection(headers)):
            raise ValueError("Source workbook columns changed")
        output=[]
        for row in rows:
            if not text(row[0]):continue
            obj=dict(zip(headers,row))
            item=permit(obj) if is_permit else report(obj,src["year"])
            if not item["number"]:raise ValueError("Missing permit number")
            item["_grid"]=grid_values(obj)
            output.append(item)
        if not output:raise ValueError("Empty workbook")
        return output
    finally:workbook.close()


def write(path, data):
    body=(json.dumps(data,separators=(",",":"),ensure_ascii=False)+"\n").encode()
    path.write_bytes(gzip.compress(body,compresslevel=7,mtime=0) if path.suffix==".gz" else body)


def combine(permits, reports):
    by_key=defaultdict(list)
    for i,p in enumerate(permits):by_key[(normal(p["number"]),p["sid"])].append(i)
    seen=Counter((r["year"],normal(r["number"]),r["sid"]) for r in reports)
    items=[[p,[]] for p in permits]
    counts=defaultdict(Counter)
    for r in reports:
        duplicate=seen[(r["year"],normal(r["number"]),r["sid"])]>1
        index,status=match_report(r,permits,by_key,duplicate)
        r["status"]=status
        counts[r["year"]][status]+=1
        if index is None:items.append([None,[r]])
        else:items[index][1].append(r)
    return items,dict(counts)


def refresh(root=ROOT,fetcher=fetch, now=None):
    config=json.loads((root/"web/config.json").read_text())
    target=root/"web/data"
    target.mkdir(exist_ok=True)
    index=target/"index.json"
    history=json.loads(index.read_text())["editions"] if index.exists() else []
    sources=resources(fetcher,config)
    previous={r["year"]:r for r in history[0]["sources"]} if history else {}
    if config["reportYears"]=="all" and set(previous)-{s["year"] for s in sources}:
        raise ValueError("A previously retained annual resource disappeared from the catalogue")
    stamp=now or datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00","Z")
    permits,reports=[],[]
    for s in sources:
        raw=fetcher(s["url"])
        s["sha256"]=sha256(raw).hexdigest()
        parsed=records(raw,s)
        if s["year"] in previous and len(parsed)<.85*previous[s["year"]]["count"]:
            raise ValueError("Source row count unexpectedly fell by more than 15%")
        s["count"]=len(parsed)
        (reports if s["year"] else permits).extend(parsed)
    source_id=sha256(json.dumps([sources,config["rowsPerShard"],"match-v1"],sort_keys=True).encode()).hexdigest()[:20]
    with TemporaryDirectory(dir=target) as temp:
        tmp=Path(temp)
        if not history or history[0]["id"]!=source_id:
            values,counts=combine(permits,reports)
            # Lexicographic municipality order makes one local query fetch just its relevant shards.
            order=lambda pair:(normal(pair[0]["municipality"]) if pair[0] else "", (pair[0] or pair[1][0])["number"],(pair[0] or pair[1][0])["sid"])
            values.sort(key=order)
            size=int(config["rowsPerShard"])
            if not 250<=size<=10000:raise ValueError("rowsPerShard must be between 250 and 10,000")
            directory=tmp/source_id
            directory.mkdir()
            places=sorted({p["municipality"] for p in permits if p["municipality"]},key=normal)
            purposes=sorted({r["category"] for r in [*permits,*reports] if r["category"]},key=normal)
            shards=[]
            for offset in range(0,len(values),size):
                chunk=values[offset:offset+size]
                filename=f"part-{offset//size:03}.json.gz"
                payload=[[[p[k] for k in PERMIT_FIELDS] if p else None,[[r[k] for k in REPORT_FIELDS] for r in rr]] for p,rr in chunk]
                write(directory/filename,payload)
                shards.append([filename,order(chunk[0])[0],order(chunk[-1])[0],len(chunk)])
            manifest={"permitFields":PERMIT_FIELDS,"reportFields":REPORT_FIELDS,"municipalities":places,"purposes":purposes,
                      "years":sorted(counts,reverse=True),"matches":counts,"shards":shards,
                      "locationFlags":location_flags(values)}
            write(directory/"catalogue.json.gz",manifest)
            if not (target/source_id).exists():directory.rename(target/source_id)
            entry={"id":source_id,"capturedAt":stamp,"sources":sources,"permitCount":len(permits),"annualCount":len(reports),"matches":counts}
            history=[entry,*(e for e in history if e["id"]!=source_id)]
        limit=config["retainedEditions"]
        if not isinstance(limit,int) or not 2<=limit<=15:raise ValueError("retainedEditions must be between 2 and 15")
        write(tmp/"index.json",{"checkedAt":stamp,"editions":history[:limit]})
        (tmp/"index.json").replace(index)
        for e in history[limit:]:
            if re.fullmatch(r"[a-f0-9]{20}",e["id"]):shutil.rmtree(target/e["id"],ignore_errors=True)
    print(f"Checked {len(permits):,} permit sources and {len(reports):,} annual reports at {stamp}.")


if __name__=="__main__":refresh()
