from collections import defaultdict
from copy import deepcopy
from pathlib import Path
from tempfile import TemporaryDirectory
import json
import sys
import unittest
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
from refresh import PERMITS,ANNUAL,API,combine,date_field,amount,refresh,permit,report


def sample_permit():
    return permit({"PermitNo":"P1","SourceID":"Src01 - Test River","ClientName":"Test Club","P_Municip":"Guelph",
                   "PurposeCat":"Commercial","SPurpose":"Irrigation","SurfGrnd":"Surface","MaxL_Day":400,
                   "Days_Year":30,"IssuedDate":"2018-10-15","RenewDate":None,"ExpiryDate":"2024-10-15","Permit_End":None,"ACTIVE":"Yes"})


def sample_report():
    return report({"Year":2022,"Permit Number":"P1","Source ID":1,"Source Name":"TEST  River","Purpose Category":"Commercial",
                   "Specific Purpose":"Irrigation","Surface or Ground Water":"Surface","Source Taking Amount (Litres)":"0"},2022)


class Match(unittest.TestCase):
    def test_full_term_and_unique_name_required(self):
        for changes,expected in [({},"matched"),({"issued":"2022-03-01"},"partial-year"),({"renewed":"2022-02-01"},"partial-year"),
                                 ({"ended":"2021-01-01"},"outside-term"),({"source":"Other"},"source-name-differs"),
                                 ({"issued":""},"term-unknown"),({"sid":"2"},"no-permit-source")]:
            with self.subTest(expected=expected):
                items,_=combine([{**sample_permit(),**changes}],[sample_report()])
                self.assertEqual(items[-1][1][0]["status"],expected)
                self.assertEqual(items[-1][1][0]["amount"],0)
                self.assertEqual(items[-1][0] is not None,expected=="matched")

    def test_ambiguous_source_or_report_stays_unattached(self):
        p,r=sample_permit(),sample_report()
        for pp,rr in [([p,deepcopy(p)],[r]),([p],[r,deepcopy(r)])]:
            items,counts=combine(pp,rr)
            self.assertEqual(counts[2022]["ambiguous-source"],len(rr))
            self.assertTrue(all(x[0] is None for x in items[len(pp):]))

    def test_dates_and_missing_codes(self):
        self.assertEqual(date_field(44927),"2023-01-01")
        self.assertEqual(amount("NR",True),"NR")
        self.assertEqual(amount("2.88E+11",True),288000000000)
        for v in ["NaN","-1","UNKNOWN"]:
            with self.assertRaises(ValueError):amount(v,True)

    def test_atomic_refresh_and_changed_year_scope(self):
        with TemporaryDirectory() as d:
            root=Path(d);(root/"web").mkdir()
            config={"reportYears":"all","rowsPerShard":250,"retainedEditions":3}
            (root/"web/config.json").write_text(json.dumps(config))
            years=[2022]
            def fetch(url):
                if not url.startswith(API):return b"workbook"
                names=["Data"] if url.endswith(PERMITS) else [f"{y} Annual Water Taking" for y in years]
                return json.dumps({"result":{"license_id":"OGL-ON","license_title":"Open Government Licence Ontario","resources":[
                    {"name":n,"id":n,"url":"https://files.ontario.ca/"+n.replace(" ","_")+".xlsx"} for n in names]}}).encode()
            def workbooks(raw,src):
                return [sample_permit()] if not src["year"] else [{**sample_report(),"year":src["year"]}]
            with patch("refresh.records",side_effect=workbooks):
                refresh(root,fetch,"2024-01-01T12:00:00Z")
                path=root/"web/data/index.json";old=json.loads(path.read_text())
                refresh(root,fetch,"2024-02-01T12:00:00Z")
                after=json.loads(path.read_text())
                self.assertEqual(old["editions"],after["editions"])
                years.append(2023)
                refresh(root,fetch,"2024-03-01T12:00:00Z")
                self.assertEqual(len(json.loads(path.read_text())["editions"]),2)
                saved=path.read_bytes()
                with self.assertRaises(OSError):refresh(root,lambda _:(_ for _ in ()).throw(OSError("offline")))
                self.assertEqual(saved,path.read_bytes())
