# Water Rights

Search Ontario’s permit-to-take-water register by municipality, holder, purpose, permit number or source. Compare the authorized maximum daily amount with the separately reported annual taking at that same source when the identifiers and dates support a match.

[Open Water Rights](https://coolcode.ca/waterrights/) · [Worked source comparisons](https://coolcode.ca/waterrights/ontario-permit-and-use/)

<!-- coolcode:guide -->
Search Guelph for Speed River or a named permit holder. Select a source to read its maximum litres per day alongside the litres reported for the selected year. Keep a source to compare it with a second record. The annual-report view includes unresolved rows under Municipality unassigned. Ontario’s annual files exclude e-Permits and list only the reporting years supplied in the catalogue.
<!-- /coolcode:guide -->

## Inputs, results and dates

- [Ontario Permit to Take Water](https://data.ontario.ca/dataset/permit-to-take-water) contains active and inactive permit-source rows. The display uses P_Municip, the workbook’s current-municipality field. Spelling, missing municipalities and permit holders are retained as published. ACTIVE reports the flag on the register’s extraction date. Maximum litres per day and the separately published number of permitted days per year are different fields.
- [Ontario Water Taking](https://data.ontario.ca/dataset/water-taking) reports withdrawals declared by the holder. The initial annual files cover 2019, 2020 and 2022. The catalogue did not list a 2021 workbook. The publisher’s annual-use metadata excludes e-Permits. The current selection shows source taking amount in litres/year and omits the permit-wide total repeated across source rows. Reported zero, NR (not reported), other missing values and an absent record stay distinct.
- [Ontario’s licence](https://www.ontario.ca/page/open-government-licence-ontario) applies to these provincial workbooks. [BC’s separately published water licence layer](https://catalogue.data.gov.bc.ca/dataset/water-rights-licences-public) is marked Access Only. The Ontario directory does not include BC bulk records.

The initial 26-01 permit workbook has 72,515 source rows. The three annual workbooks contain 31,549 source-year reports. Each edition records publisher resource IDs, workbook names, SHA-256 hashes, row counts and actual capture time. The last successful source check is separate from the capture timestamp and the reporting year. The tool keeps selected fields, excluding addresses and coordinates. Links take the reader to the original workbooks.

## Match rules

1. Extract the numeric source ID and description from the register’s SourceID field (e.g. Src01 - Speed River). Require an exact permit number and the same numeric source ID. No lookup by approximate name or geography is used.
2. Compare both source names after Unicode normalization, case folding and whitespace normalization. Multiple permit rows for the same key or duplicate annual reports for that key and year are excluded from a resolved match.
3. Require recorded dates covering January 1 through December 31. Use the latest of issue and recorded renewal dates and the earliest of recorded expiry and end. A missing issue or both end dates, inconsistent term, partial coverage or no overlap leaves the report unmatched. This is conservative because the annual workbook does not contain the dates within the year when the taking happened.
4. Attach the annual source quantity only after those checks. With an unresolved report, keep its annual amount and reason independently searchable, with municipality, holder and limit unassigned. A permit-source row with no matched report leaves the annual amount unknown. The interface does not divide a whole-year amount by a daily limit or infer compliance.

The register and the annual workbook can describe the same source differently. When a category, purpose or water type differs, the detail view shows both classifications. The purpose filter follows the selected view. CSV exports retain both sets of labels and flag differences for paired rows. An empty flag means there was only one side to the comparison.

For matched rows the collector also compares published UTM zone, easting and northing numerically before discarding those fields. Only a comparison flag is retained. Even a small rounding difference can produce a warning. A discrepancy does not establish that the two records refer to different sources. This check leaves the matching rules and reported amounts unchanged. Older editions without this comparison export “Not checked”.

The record selector toggles between the complete permit register and the selected year’s annual reports. A permit search can include terms outside the selected year. Use the match filter to see records that passed all checks. The municipality input accepts a published register label; Search all Ontario preserves the text and purpose filters. The browser retrieves the municipality’s relevant snapshot files before rendering; an all-Ontario lookup loads the whole saved edition. Matching rows can be exported as CSV. Searches send no input to the regulator. Shared links explicitly encode the filters and retained edition.

## Expand or customize

Edit `web/config.json`. The default `reportYears: "all"` selects every catalogue resource named YYYY Annual Water Taking; an explicit array such as `[2020, 2022]` reduces the coverage for a new edition. The collector discovers the current permit workbook from the official catalogue without relying on its filename. `defaultMunicipality` and `defaultPurpose` change the starting search. `rowsPerShard` controls download granularity between 250 and 10,000 rows. `retainedEditions` accepts 2–15 and defaults to three. Older editions retain their own matching metadata and years. A link to a removed edition discloses the fallback to the latest data.

Before changing the source/match model, check its headers, units and the published glossary; advance the edition algorithm version in `scripts/refresh.py` if the serialized data or match interpretation changes. The current directory is province-wide; the chosen municipality only controls what the visitor sees initially.

## Refresh and deployment

The source workflow runs on the fifth of each month at 11:23 UTC, on manual dispatch and on changes to the collector, settings or source workflow on main. It resolves the two public catalogue records, loads all selected XLSX files, validates schemas, years and row counts, then commits a successful check. A failed source download or validation preserves the previous index. The independent schedule guard runs Thursdays at 15:09 UTC. It can restore schedules disabled for inactivity. The public freshness probe reads `/waterrights/data/index.json` at `checkedAt`.

For a local refresh and build:

```sh
python3 -m pip install -r scripts/collect-requirements.txt
python3 scripts/refresh.py
node --test tests/*.test.mjs
python3 -m unittest discover -s tests -v
python3 scripts/build.py
python3 tests/browser_smoke.py
```

The collector uses openpyxl to parse the official workbooks. The build, unit tests and browser do not require a source-network connection. The browser test uses Playwright Chromium; set `CHROMIUM_PATH` to use an installed browser. After checking the implementation and capture, commit to main. Pages tests and publishes new code, and a successful main-branch collector completion triggers another offline Pages build using the latest main. The worked comparison and sitemap are readable without JavaScript.

## Exploring and comparing sources

Use **Order by** to rank the current results by annual withdrawal or daily permit
limit, or to browse source names alphabetically. Missing quantities follow numeric
ones, including reported zeros. The search link and CSV keep the selected order.
Use **Reset search** to restore the configured defaults within the current edition.

Keep a source and step through the results with **Next source**. The chart shows
full-year matches for the selected source (A) and the kept source (B), with
permit numbers and source IDs beside the names. Each bar starts at zero and
uses the largest numeric annual amount in the displayed series as its scale.
The year links open Ontario’s annual workbooks. Only years in the selected
edition appear. A missing match, an NR code and a recorded zero remain distinct.
The chart never plots daily permit limits against annual totals. The kept
source stays in this tab until you clear it, reset, change year or switch edition.
