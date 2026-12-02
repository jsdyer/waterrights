from html import escape
import gzip
import json

STATUS={"matched":"Full-year source match","no-permit-source":"No matching permit and source ID",
        "partial-year":"Only part of the year covered","source-name-differs":"Different source names",
        "term-unknown":"Permit term unknown","outside-term":"Outside permit term","ambiguous-source":"Ambiguous source"}


def number(v):
    if isinstance(v,(int,float)):
        return f"{v:,}"
    return {"NR":"Not reported (NR)","NA":"Not available (NA)"}.get(v,"Unreported")


def study(stage):
    latest=json.loads((stage/"data/index.json").read_text())["editions"][0]
    folder=stage/"data"/latest["id"]
    with gzip.open(folder/"catalogue.json.gz","rt") as f:m=json.load(f)
    first,second=None,None
    for file,*_ in m["shards"]:
        with gzip.open(folder/file,"rt") as f:rows=json.load(f)
        for p,reports in rows:
            if p and p[:2]==["3180-AYRSL2","1"]:
                first=(dict(zip(m["permitFields"],p)),[dict(zip(m["reportFields"],r)) for r in reports])
            for r in reports:
                if r[:3]==[2022,"87-P-1063","20002685"]:second=dict(zip(m["reportFields"],r))
        if first and second:break
    result=['<h2>Speed River, Guelph</h2>']
    if first:
        p,reports=first
        result.append(f'<p>{escape(p["holder"])} holds permit {escape(p["number"])}, source {escape(p["sid"])} in this register edition. Its {escape(p["source"])} row lists {number(p["limit"])} litres per day and {number(p["days"])} permitted days per year.</p>')
        if reports:
            result.append('<div class="table-wrap"><table><thead><tr><th scope="col">Reporting year</th><th scope="col">Reported source taking (litres/year)</th></tr></thead><tbody>')
            for r in sorted(reports,key=lambda x:x["year"]):result.append(f'<tr><th scope="row">{r["year"]}</th><td>{number(r["amount"])}</td></tr>')
            result.append('</tbody></table></div>')
        else:result.append('<p>This edition contains no full-year report match for the example source.</p>')
    else:result.append('<p>The retained permit edition has no row for this example source.</p>')
    result.append('<p><a href="../?municipality=Guelph&amp;view=permits&amp;year=2022&amp;q=3180-AYRSL2#filters">Open the Speed River permit and its source reports</a>.</p><h2>Canard River annual report</h2>')
    if second:
        result.append(f'<p>The 2022 annual workbook lists permit {escape(second["number"])}, source {escape(second["sid"])} ({escape(second["source"])}), with {number(second["amount"])} litres reported for the year. Match status in this edition: {STATUS[second["status"]]}. </p>')
        # If a later edition supplies a match, find the example under all municipalities.
        place="*" if second["status"]=="matched" else "-"
        result.append(f'<p><a href="../?municipality={place}&amp;view=reports&amp;year=2022&amp;q=87-P-1063#filters">Open the Canard River report and check its match status</a>.</p>')
    else:result.append('<p>This edition does not contain the original 2022 Canard River example report.</p>')
    result.append('<h2>How many reports matched?</h2><div class="table-wrap"><table><thead><tr><th scope="col">Reporting year</th><th scope="col">Annual source rows</th><th scope="col">Full-year matches</th><th scope="col">Unmatched</th></tr></thead><tbody>')
    for year,counts in sorted(latest["matches"].items()):
        total=sum(counts.values());matched=counts.get("matched",0)
        result.append(f'<tr><th scope="row">{int(year)}</th><td>{total:,}</td><td>{matched:,}</td><td>{total-matched:,}</td></tr>')
    result.append('</tbody></table></div>')
    result.append('<p>Edition captured '+escape(latest["capturedAt"].replace("T"," ").replace("Z"," UTC"))+'. The source workbooks retained for this edition are:</p><ul>')
    for resource in latest["sources"]:result.append(f'<li><a href="{escape(resource["url"],quote=True)}">{escape(resource["file"])}</a></li>')
    result.append('</ul>')
    return "".join(result)
