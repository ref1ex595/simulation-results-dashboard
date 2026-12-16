# Decisions

Why the dashboard works the way it does: assumptions, design choices, what else was considered, what is missing, and what I would ask an engineering domain expert. I have no CAE background, so every assumption that needs domain knowledge is marked as such.

## 1. What the supplied data shows

Read from the nine files (and pinned in `tests/test_supplied_inputs.py`), peak magnitude within 0-50 Hz:

| | rev1 | rev2 | rev3 |
|---|---|---|---|
| Bracket | 19.9 mm @ 37.6 Hz, FAIL | 22.0 mm @ 37.8 Hz, FAIL | 13.8 mm @ 37.8 Hz, PASS |
| Housing | 16.7 mm @ 37.6 Hz, FAIL | 14.9 mm @ 37.8 Hz, PASS | 14.2 mm @ 37.8 Hz, PASS |
| Lens | 18.0 mm @ 37.8 Hz, FAIL | 16.1 mm @ 37.8 Hz, FAIL | 17.5 mm @ 37.8 Hz, FAIL |

Observations that shaped the design:

- Every component has its peak at 37-38 Hz, which looks like one resonance shared by the assembly. The whole-sweep peak is the same sample as the in-range peak in all nine files, so the content above 50 Hz never decides anything here, but it is still drawn.
- **The revisions were not sampled at the same frequencies.** rev1 has 37.6 Hz where rev2/rev3 have 37.8 Hz; rev1 Lens has 36.8 Hz and no 44.3 Hz. Subtracting curves point by point needs a value for both revisions at every frequency, so where only one revision has a sample the other must be estimated (see 4.4 for how that is kept visible).
- Bracket gets worse before it gets better (rev2 is the worst), and Lens improves in rev2 then regresses in rev3 while still failing. The trace view has to show non-monotonic histories, not just first vs last.
- Housing rev2 passes with 0.1 mm margin. Small margins are shown explicitly, because a pass at 14.9 mm and a pass at 5 mm are not the same engineering situation.

## 2. Assumptions

**Data meaning**
1. A **project** and a **component** are the same thing here: the CSV file name (`Bracket.csv` is project "Bracket"). The task uses both words; with one file per component per revision there is nothing to tell them apart. *Question for the expert, see section 7.*
2. A **revision** is a folder name. Revisions are ordered naturally (`rev2` before `rev10`), not alphabetically.
3. "Magnitude [mm]" is a displacement amplitude, so it cannot be negative. Negative values are rejected as invalid data.
4. The limit range is inclusive at both ends: a sample at exactly 50.0 Hz is assessed; exactly 15.0 mm passes.

**The assessment**
5. The peak is the **highest sampled value**. I do not interpolate or fit a curve to find it, and pass/fail uses measured samples only. (The one place with estimated values is the difference chart in 4.4; they are drawn hollow and never feed a result.) A real resonance peak can sit between two samples and be higher than both; the dashboard says on every chart that lines only join samples, and this is the first question for the expert.
6. Ties are reported at the lowest frequency.
7. Three outcomes, not two: **PASS**, **FAIL**, **INCONCLUSIVE**. A file whose data stops before 50 Hz, or has no samples in 0-50 Hz, cannot honestly be called a pass, because the missing part could contain a higher peak. A file can still FAIL with partial data (an exceedance is an exceedance). The supplied files all reach 200 Hz, so this never triggers on them; it is tested with made-up files.
8. **Coverage is only checked at the end of the range.** A result is inconclusive when the data stops before 50 Hz; gaps *inside* 0-50 Hz are not judged. A strict gap rule cannot be applied without domain input: the supplied files themselves jump from 5 to 21.3 Hz and from 48.3 to 60 Hz, so any simple "no gap wider than X" rule would make every supplied result inconclusive. (Raised in code review; kept as a documented limitation and an expert question.)
9. The supplied files start at 5 Hz, so 0-5 Hz is not sampled. I treat the samples given as the solver's output and do not mark this as inconclusive (otherwise every file would be). *Question for the expert.*
10. **Lower peak = better.** "Improved / degraded / unchanged" compares the in-range peak with the previous revision (trace) or with the demand's origin (demand history). Changes of 0.05 mm or less count as unchanged: half the 0.1 mm resolution of the data. It is one constant (`TREND_TOLERANCE_MM`). The difference is rounded before the comparison, so floating-point noise (15.05 - 15.0 = 0.05000000000000071) cannot turn "unchanged" into "degraded".

**Files**
11. Revision order comes from the folder name, compared naturally (`rev2` < `rev10`). A folder name without a number (e.g. `final`) would sort by letters and could land before `rev1`, which would hide it from demand histories, so the import report warns about such names. An explicit revision order (or a date) would remove this assumption; see questions.
12. Units must match exactly. A file in `[m]` is rejected with a clear message, not converted: silent conversion could hide an export mistake upstream, and an engineer should decide.
13. Duplicate frequencies are rejected (which value is right is ambiguous). Rows out of order are sorted, with a warning in the import report. Two files for the same component in one revision (possible on a case-sensitive disk: `Bracket.csv` and `Bracket.CSV`) are never merged: the first in name order is imported and the second is reported as an error, so neither silently overwrites the other.
14. A file that disappears keeps its stored data and is reported once as `missing`: demands may point at it, so deleting it would break traceability. If it comes back with the same content it is simply "unchanged".
15. A file that was valid and then changes into an invalid file keeps its last valid data; the import report and the result page say the shown data is from the last valid import. A file that cannot be read at all (for example locked by another program) is reported the same way and is checked afresh on the next import, even if its content never changed.

**Demands**
16. A demand is raised from a **finding** (a non-passing result: FAIL or INCONCLUSIVE) or manually. Raising one from a passing result is refused with a message suggesting a manual demand, since "follow up on a pass" needs its own wording.
17. Only one active (not Resolved) demand per originating finding. This is enforced twice: the API answers 409 Conflict (also when reopening a resolved demand would create a second active one), and a partial unique index in the database makes it impossible even if two requests arrive at the same moment. A demand raised on rev1 covers rev1 and every later revision of that component, so the UI points rev2 and rev3 to it ("Tracked by demand 1, raised on rev1") instead of inviting a replacement demand for each revision. A separate demand is still possible, as a secondary action.
18. Resolution is always manual. A later PASS updates the demand's "latest" result and shows a note ("latest result passes; resolve once the change is confirmed"), never the status.

## 3. Architecture

```text
CSV folders --> ingest.py (discover, hash, parsing.py validates, assessment.py calculates) --> SQLite
SQLite --> services.py (queries, demand rules) --> main.py (FastAPI routes, schemas.py shapes) --> React pages
```

Each layer can change without the others: `parsing.py` and `assessment.py` are pure functions with no database or web code (easy to test, reusable for a different input format); `services.py` holds the rules; `main.py` only maps HTTP to service calls and errors to status codes; the frontend never reads CSV and never calculates metrics. It only formats what the API returns. (I initially calculated the overview trend in the browser and moved it to the API for this reason.)

**Database tables:** `projects`, `revisions`, `results` (one per project x revision, with the calculated summary), `samples`, `source_files` (path, SHA-256, status, error), `demands`, `demand_events`. Unique constraints (`project+revision`, `result+frequency`, file path, project name, revision name) make duplicates impossible in the database itself, not just in the code.

**Why SQLite:** one file, no server to install, part of Python, transactional, and enough for a single-team review tool with thousands of samples. The cost: one writer at a time and no network access, so a multi-user deployment would move to PostgreSQL. Because everything goes through SQLAlchemy, that is a connection-string change (`SIM_DATABASE_URL`) plus a migration tool.

**Change detection:** each file's SHA-256 hash is stored. Same hash = skip. Different hash = re-validate and replace that result's samples and summary **in the same row**, so demands keep pointing at it. Hashing the content (not the modified time) means a file that was touched but not changed is not re-imported, and a changed file with an old timestamp is still caught.

**Stored summaries:** the peak, margin, status and reason are calculated at import and stored, together with the limit and range used. Lists and demand histories do not recalculate, and if the criterion ever changes, old results still say what they were judged against.

**Demand origin snapshot:** a demand stores a frozen copy of the finding (revision, metric, value, frequency, limit, range, status, file hash) plus a link to the result. If the origin CSV is re-imported with different numbers, the demand still shows what the engineer saw when raising it, and flags "re-imported with different data since". Every status and description change is logged in `demand_events`.

**Demand history is computed, not copied:** a demand's per-revision results are the component's results from the origin revision onwards, looked up live. New revisions appear after the next import with no extra step, and there is no second copy of the numbers to fall out of sync. (Alternative considered: a link table written at import time. It adds a write path and a sync problem for little gain at this size.)

**Import trigger:** explicit, by command (`python -m app.ingest`) or the **Import CSV files** button (`POST /api/import`), with a per-file report. I chose explicit over a file watcher so the engineer knows when the data changed and sees what failed. A lock prevents two imports running at once.

## 4. Chart and UI choices

1. **Frequency response chart:** linear axes (the range of interest, 0-200 Hz, is narrow enough that a log axis would compress the important part), straight segments between samples (no smoothing, which would invent a curve shape), and every sample drawn as a dot so the sparse sampling (15 points) is visible. The 0-50 Hz assessed range is shaded and labelled, the part of it above the limit gets a light red tint, the 15 mm limit is a dashed line with its value, and the selected and base revisions' in-range peaks are ringed dots (the other revisions stay plain grey context). Only the selected revision's peak gets a text label; labelling every peak made them collide next to the limit line.
2. **Full response / Focus 0 to 50 Hz** toggle: the full sweep is useful context, but the resonance occupies a few Hz of a 200 Hz axis. Focusing on the assessed range makes the peak readable. Switching zooms the axes smoothly with the same motion as the switch's own highlight (420 ms, none when the computer asks for reduced motion), so the eye can follow the peak from one view to the other. In Focus the lines run to the edge of the plot and are cut there, instead of stopping at the last sample below 50 Hz.
3. **One project page instead of separate result and compare pages.** Revision tabs (with each revision's status and peak) pick the selected revision; the chart overlays it (accent colour) on a base revision (orange) and, optionally, the other revisions (grey), with a legend that says which is which. The Assessment card beside the chart gives the reason in words, the margin, the full-range peak, the samples assessed, the neighbouring samples around the peak (how coarse the peak resolution is) and the source file with its SHA-256. Old `/projects/X/compare?base=&target=` links are redirected to the same page.
4. **Revision comparison:** a metrics table (peak, frequency, margin, full-range peak, samples over the limit) and a **difference chart** (target minus base, below zero means less displacement). The revisions were sampled at different frequencies, so the curve uses the union of both grids inside the range both cover; where only one revision has a sample, the other's value is a straight-line estimate between its two neighbours, drawn as a **hollow dot** and named in a note above. Nothing is extrapolated past either curve's ends. "Largest decrease / increase" is read only at frequencies both revisions sampled, so it never rests on an estimate. (Earlier version: no difference chart at all, to avoid estimates. The hollow-dot rule keeps the estimate visible instead of hiding the chart.)
5. **Across revisions:** a table per project with result, peak, change vs the previous revision, trend arrow and the project's demands, plus "(was fail)" when a result flipped. The demand page keeps a small peak-per-revision chart with the limit line, which shows Bracket's rise-then-fall at a glance.
6. **Status:** always a coloured dot **and the word** (Pass, Fail, Inconclusive) on a tinted badge, never colour alone. In the peak-per-revision chart a fail point is a diamond and a pass point a circle, with the word in the label. The small status marks in the sidebar and the revision tabs differ by shape too (circle pass, diamond fail, ring inconclusive) and carry the word for screen readers.
7. **Overview** as the home page, because the first question is "where do we stand overall?": one summary card (components not passing in their latest revision, open demands, files with import problems) and an assessment matrix (component x revision, with the part's picture when one exists in the input folder). Each cell links to that revision and states status, peak and frequency. Import status has its own **Imports** page.
8. **The criterion is on every page**, with the note that this is a data-review check, not a full safety assessment, so a PASS badge is never read as "safe".
9. **Demands table:** filters for status, project and latest result ("open demands whose latest result now passes" is the review queue for closing items), inline status change, per-revision result chips, links to the origin result and to the origin vs latest comparison.
10. **Visual system**, built against a written UI guide: the Inter font (self-hosted, so no request to a font service), a 4 px spacing grid, one type scale, two shadow levels. A left sidebar (Overview, Demands with an open count, Imports, each project with a status dot) that becomes a top bar on windows narrower than 1200 px (below that the 240 px sidebar left the tables too little room). **Light and dark themes** follow the computer's setting, with a System / Light / Dark switch remembered on the device. One accent colour, **indigo**, for selection, links and the main button (not the default link blue, so "selected" never looks like "a link"), and the colours engineers already read without a legend: green pass, red fail, amber inconclusive. The chart uses the accent for the selected revision, orange for the base and grey for the rest. (Earlier versions used a fixed art palette and then plain blue.)
    - **Contrast was measured for every pair, not eyeballed** (WCAG minimum: 4.5:1 for text, 3:1 for lines and borders). Light theme: body text 17.9:1, muted text 5.7:1 on cards (4.9:1 on a hovered table row), links 6.9:1, the main button 7.4:1, Pass / Fail / Inconclusive badges 5.1 / 5.5 / 6.8:1, control borders 3.2:1, the grey chart line 3.7:1 (3.4:1 inside the shaded range). Dark theme: body text 16.3:1, muted text 6.9:1, links 6.1:1, badges 7.3 / 5.8 / 9.0:1, control borders 3.7:1, grey chart line 3.5:1 (3.2:1 in the range).
    - **Colour blindness:** the chart colours were run through the three common colour-blindness simulations (Machado 2009). Every pair of lines stays clearly apart (colour difference at least 22.9 ΔE), but red and green pass / fail fall to 5.4 ΔE for deuteranopia in dark mode, which is why status is never shown by colour alone (item 6).
    - **Behaviour:** menus, dialogs and messages are drawn by the app and work with the keyboard (arrows, Esc, focus returns to where it was); a "Skip to content" link; focus rings for keyboard users only. Loading placeholders shaped like the content appear only if loading takes over 120 ms, so fast loads never flicker. The chart library (most of the JavaScript) loads separately while the browser is idle, so the first screen does not wait for it. Clicking a tab or filter never moves the page. The view (revision, base, chart range, filters) lives in the address, so Back, refresh and a shared link land on the same view. Forms never grey out their submit button: they say what is missing under the field. Reduced-motion settings are respected. When loading fails, the page says so with a Try again button and never shows "nothing here" or "no demand covers this" in its place; if the chart code cannot be downloaded, only the chart's place shows the error. Millimetres are shown with one decimal, and a second one when the data has it, so a 15.04 mm failure never reads "15.0 mm, Fail".
    - **Tables never scroll sideways on a desktop screen** (the UI guide's rule: hide minor columns or use a detail view instead). The Overview cells let the frequency drop to a second line. The Demands table measures its own width (a CSS container query) and, when it is too narrow for every column, hides the two that repeat something else in the row: Origin (the description and the first result chip say it, the Details page shows it in full) and Latest (the last chip). On a phone, or at 200 % zoom, a wide table scrolls inside its own box and the page stays put, which WCAG's reflow rule allows for data tables.
    - **Every control can be hit with a finger:** buttons, tabs and standalone links have a click area of at least 44 x 44 px (an invisible layer around the smaller visible control), checked by clicking 21 px out from each control's centre.
    - **Checked** in the production build, light and dark: no sideways page or table scrolling at 16 window widths from 901 to 1920 px; phone 375 and 320 px, tablet 768 px, 640 x 400 (a laptop at 200 % zoom) with no sideways page scrolling; contrast passes for every text; the font loads; keyboard-only use works (sensible Tab order, focus ring on keyboard focus only, the dialog keeps focus inside and gives it back on Esc); scrolling with the pointer over a table or the sidebar moves the page unless that box has more to show; a tab or filter click moves the page 0 px; two quick clicks never undo each other.

## 5. Alternatives considered

| Choice | Alternative | Why not (for now) |
|---|---|---|
| SQLite | PostgreSQL | Needs a server; no benefit for one team and this data size. Easy switch later via SQLAlchemy. |
| `create_all` on start | Alembic migrations | One schema version so far; migrations are the first thing to add before the schema changes with real data in it. |
| Hash-based change detection | Modified time | Timestamps change on copy without content changes and can be preserved on real changes. |
| Difference curve on the union of both grids, estimates drawn hollow | Resample both onto one even grid; or no difference curve at all | An even grid would make every point an estimate and hide which ones were measured; no curve hides where the change happens. Peak deltas and the largest change use measured samples only. |
| Explicit import | File-system watcher | Silent background changes are harder to trust and to debug; explicit is clearer for a review tool. |
| Recharts | Plotly | Plotly gives zoom/pan for free but its bundle is several MB; Recharts is built for React and enough here. |
| Plain React state + small `useApi` hook | React Query, Redux | Few screens, no shared client cache needed; fewer dependencies to explain and audit. |
| JavaScript | TypeScript | TypeScript would catch shape mismatches with the API; the Pydantic schemas plus `/docs` cover the contract for this size. First thing I would add if the UI grows. |
| Computed demand history | Link table written at import | See 3; avoids a second copy of the data. |

## 6. Limitations and future improvements

- **Peak between samples:** offer a parabolic or spline estimate of the true peak around the highest sample, clearly labelled as an estimate next to the sampled value, once an expert confirms it is meaningful for this solver.
- Authentication and "who changed this demand"; events currently record what and when, not who.
- Alembic migrations; PostgreSQL for multi-user use.
- Frontend tests (component tests with Vitest and an end-to-end click-through with Playwright). The backend has 85 tests; the UI was checked in a browser by hand and with measuring scripts (see item 10), not by automated tests that run on every change.
- Load related rows in bulk: the list endpoints (results overview, demands) look up each item's results one by one. Fine for 9 results and a handful of demands; with hundreds of revisions it should fetch everything in one or two queries.
- An explicit revision order (or a revision date) instead of ordering by folder name.
- Configurable criteria per project (different limits for different components) and criterion history.
- Upload CSVs through the UI instead of placing them in the input folder.
- Comments on demands, assignees, due dates; export of the demand table.
- Comparing more than two revisions at once on one chart.

## 7. Questions for an engineering domain expert

1. **Peaks between samples:** the curves have 15 samples, about 2 Hz apart near the resonance. Should the review use the highest sample (current behaviour), an interpolated peak, or should the solver be asked for a finer frequency step near resonances?
2. **0-5 Hz:** the files start at 5 Hz. Is the response below 5 Hz known to be negligible (rigid-body region), or should missing low-frequency data make a result inconclusive?
3. **Project vs component:** is a "project" a product (e.g. a lamp assembly) containing several components, or is each component its own project? The data model can hold either; the UI currently treats them as the same.
4. **What does Magnitude mean exactly:** peak or RMS displacement, absolute or relative to the mount, and at which point on the part?
5. **Is 15 mm the same limit for every component?** A lens and a bracket would usually have different tolerances.
6. **Margins:** should a pass with a small margin (Housing rev2: 0.1 mm) be flagged for review, e.g. anything within 5 % of the limit?
7. **What counts as an "unchanged" response:** is 0.05 mm a sensible tolerance, or should it be relative to the solver's accuracy?
8. **Peak frequency shifts:** Bracket and Housing peak at 37.6 Hz in rev1 and 37.8 Hz later. Is a 0.2 Hz shift meaningful, or just a different sampling grid? Should a frequency shift toward a known excitation frequency be flagged even when the magnitude passes?
9. **Does anything above 50 Hz matter for other criteria** (fatigue, noise), so that the dashboard should show other rules later?
10. **Who may resolve a demand**, and what evidence is required: one passing revision, two in a row, or a physical test?
