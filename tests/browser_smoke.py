"""Exercise the real saved Ontario source records at a Pages project path."""
import csv
import gzip
import io
import json
import os
import tempfile
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from shutil import copytree
from playwright.sync_api import sync_playwright,expect

ROOT=Path(__file__).resolve().parents[1]
class Quiet(SimpleHTTPRequestHandler):
    def log_message(self,*args):pass

def main():
    dist=ROOT/"dist"
    index=json.loads((dist/"data/index.json").read_text())
    e=index["editions"][0]
    folder=dist/"data"/e["id"]
    with gzip.open(folder/"catalogue.json.gz","rt") as f:manifest=json.load(f)
    with tempfile.TemporaryDirectory() as temp:
        copytree(dist,Path(temp)/"example")
        server=ThreadingHTTPServer(("127.0.0.1",0),partial(Quiet,directory=temp))
        threading.Thread(target=server.serve_forever,daemon=True).start()
        base=f"http://127.0.0.1:{server.server_port}/example/"
        try:
            with sync_playwright() as p:
                b=p.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
                page=b.new_page(viewport={"width":375,"height":880})
                errors=[];parts=[]
                page.on("pageerror",lambda e:errors.append(str(e)))
                page.on("request",lambda r:parts.append(r.url) if "part-" in r.url else None)
                page.goto(base)
                expect(page.locator(".record").first).to_be_visible()
                assert 0<len(parts)<len(manifest["shards"])
                assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
                page.locator("#detail").get_by_role("button",name="Keep this source for comparison").click()
                page.locator(".record").nth(1).click()
                expect(page.locator("#detail .pair")).to_have_count(2)
                page.locator("#back").click()
                expect(page.locator("#detail .reference")).to_contain_text("Choose another record")
                page.locator("#forward").click()
                expect(page.locator("#detail .pair")).to_have_count(2)
                page.locator("#back-to-list").click()
                expect(page.locator(".record").nth(1)).to_be_focused()
                if e["id"]=="4601119de3a45fe7f3f7":
                    page.locator("#query").fill("Speed River")
                    page.locator("#search").click()
                    expect(page.locator("#rows .record")).to_have_count(2)
                    page.locator("#sort").select_option("daily")
                    page.locator("#keep").click()
                    page.locator("#forward").click()
                    expect(page.locator(".year-row")).to_have_count(3)
                    expect(page.locator(".year-row").first).to_contain_text("0 L")
                    expect(page.locator(".year-row").last).to_contain_text("14,369,423.1165 L")
                    assert page.locator(".year-row a").last.get_attribute("href")==next(f["url"] for f in e["sources"] if f["year"]==2022)
                    page.locator("#share").click()
                    expect(page.locator("#sort")).to_have_value("daily")
                    expect(page.locator("#total")).to_contain_text("2 annual source reports")
                    page.locator("#reset").click()
                    expect(page.locator("#sort")).to_have_value("")
                    expect(page.locator("#query")).to_have_value("")
                page.locator("#query").fill("3180-AYRSL2")
                page.locator("#view").select_option("permits")
                page.locator("#year").select_option("2022")
                page.locator("#search").click()
                expect(page.locator("#rows .record")).to_have_count(1)
                expect(page.locator("#detail h3")).to_have_text("Speed River")
                with page.expect_download() as e_download:page.locator("#download").click()
                rows=list(csv.DictReader(io.StringIO(Path(e_download.value.path()).read_text())))
                assert len(rows)==1 and rows[0]["Permit number"]=="3180-AYRSL2"
                share=page.locator("#share").get_attribute("href")
                page.goto(base+share[2:])
                expect(page.locator("#detail h3")).to_have_text("Speed River")
                expect(page.locator("#municipality")).to_have_value("Guelph")
                assert page.locator("#year option").all_text_contents()==list(map(str,manifest["years"]))
                # These differences are specific to this edition. A publisher correction
                # in a newer workbook should not break the next refresh.
                if e["id"]=="4601119de3a45fe7f3f7":
                    page.goto(base+"?municipality=Puslinch&view=reports&year=2019&q=6415-9GGPQE")
                    expect(page.locator("#detail")).to_contain_text("Permit register · Water Supply · Municipal")
                    expect(page.locator("#detail")).to_contain_text("2019 annual report · Industrial · Other - Industrial")
                    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
                    with page.expect_download() as dl:page.locator("#download").click()
                    row=next(csv.DictReader(io.StringIO(Path(dl.value.path()).read_text())))
                    assert row['Classifications differ']=='Yes' and row['Permit category']=='Water Supply'
                    assert row['Annual report category']=='Industrial' and row['Reported source litres/year']=='0'
                    if 'locationFlags' in manifest:
                        page.goto(base+"?municipality=Erin&view=reports&year=2022&q=2844-C82QEK")
                        expect(page.locator("#detail")).to_contain_text("The published coordinates differ")
                        expect(page.locator("#rows .record").first).to_contain_text("Coordinates differ")
                        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
                page.goto(base+"?municipality=-&view=reports&year=2022&q=87-P-1063")
                expect(page.locator("#rows .record").first).to_be_visible()
                expect(page.locator("#detail")).to_contain_text("No matched permit limit")
                expect(page.locator("#detail")).to_contain_text("Canard River")
                page.locator("#query").fill("<script>bad()</script>");page.locator("#all").click()
                expect(page.locator("#total")).to_contain_text("0 annual source reports",timeout=30000)
                page.goto(base)
                expect(page.locator("#rows .record").first).to_be_visible()
                pics=ROOT/"browser-checks";pics.mkdir(exist_ok=True)
                page.screenshot(path=str(pics/"mobile.png"))
                page.set_viewport_size({"width":1280,"height":900})
                page.screenshot(path=str(pics/"desktop.png"))
                with b.new_context(java_script_enabled=False,viewport={"width":360,"height":800}) as ctx:
                    guide=ctx.new_page()
                    guide.goto(base+"ontario-permit-and-use/")
                    expect(guide.locator("body")).to_contain_text("Canard River")
                    expect(guide.locator("body")).to_contain_text("Speed River")
                    expect(guide.locator("body")).to_contain_text(e["capturedAt"][:10])
                    assert guide.locator('link[rel=canonical]').get_attribute("href")=="https://coolcode.ca/waterrights/ontario-permit-and-use/"
                    assert guide.evaluate("document.documentElement.scrollWidth<=innerWidth")
                assert not errors,errors
                b.close()
            print("Browser verified municipal loading, record comparison, search, filters, unmatched report, CSV, bookmark, mobile and no-script study.")
        finally:server.shutdown()
if __name__=="__main__":main()
