# Simulation Results Dashboard

A web dashboard for reviewing frequency-response simulation results. It imports per-revision CSV files into a database, checks each result against the review criterion (**peak magnitude ≤ 15 mm between 0 and 50 Hz, inclusive**), compares revisions, and tracks engineering follow-up items ("demands") back to the finding that triggered them.

- **Backend:** Python, FastAPI, SQLAlchemy, SQLite (`backend/`)
- **Frontend:** React, Vite, Recharts (`frontend/`)
- **Design reasoning:** see [DECISIONS.md](DECISIONS.md)

## What an engineer can do

| Workflow step | Where |
|---|---|
| Select a project, see its revisions | **Overview**: a summary and an assessment matrix (component x revision, status and peak in every cell); or a project in the sidebar |
| View a revision's frequency response and key values | Project page: revision tabs, chart with the 0-50 Hz range shaded, the 15 mm limit line and the peaks marked; **Assessment** card with the reason, peak, margin, samples assessed, peak resolution and source file |
| Compare revisions | Project page **Revision comparison**: pick a base revision; selected (indigo) and base (orange) curves overlaid, a metrics table, and a difference chart (estimated points drawn hollow) |
| Trace a component across revisions | Project page **Across revisions**: result, peak, change against the previous revision, trend and linked demands for every revision |
| Understand pass/fail | The criterion is shown on every page; each result states its reason in words, e.g. "Peak 19.9 mm at 37.6 Hz is above the 15 mm limit by 4.9 mm" |
| Create and track a demand | **Create demand** on a failed result; **Demands** table with filters (status, project, latest result), status changes, description edits, history per revision and links back to the origin and to comparisons |
| Import new or changed files | **Imports** page: **Import CSV files** button (or the command line, below) with a per-file report, and every file on record with its status |

Light and dark themes follow the computer's setting; the **Theme** switch at the bottom of the sidebar (top right in narrower windows) overrides it. The page you are on, the selected revision, chart options and demand filters are part of the address, so a link or a refresh opens the same view.

## Requirements

- Python 3.11 or newer (developed with 3.13)
- Node.js 20 or newer (developed with 26) and npm

## Input files

The importer reads `<input folder>/<revision>/<Project>.csv`, for example `Inputs/rev1/Bracket.csv`. Every sub-folder is a revision and every CSV inside it is a project; nothing is hard-coded, so new folders and files are picked up on the next import. Each CSV has the header `Frequency [Hz],Magnitude [mm]`.

By default the input folder is `Inputs/` at the repository root. Set `SIM_INPUT_DIR` to use another folder.

## Setup

Windows (PowerShell):

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
cd ..\frontend
npm ci
```

macOS / Linux:

```bash
cd backend
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
cd ../frontend
npm ci
```

## Run

**1. Import the CSV files into the database** (from `backend/`):

```powershell
.\.venv\Scripts\python.exe -m app.ingest
```

This creates `backend/data/dashboard.db` and prints a report: `created`, `updated`, `unchanged`, `failed` (with the reasons) or `missing` per file. Running it again is safe: unchanged files are skipped. The command exits with code 1 if any file failed, so it can be used in a script.

Optional: create the example demands from the task (one per component, raised from its rev1 finding):

```powershell
.\.venv\Scripts\python.exe -m app.seed_demo
```

**2a. Development mode** (two terminals, live reload):

```powershell
# terminal 1, in backend/
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload
# terminal 2, in frontend/
npm run dev
```

Open http://localhost:5173. The Vite dev server forwards `/api` calls to FastAPI on port 8000.

**2b. Single server** (what a reviewer needs):

```powershell
# in frontend/
npm run build
# in backend/
.\.venv\Scripts\python.exe -m uvicorn app.main:app
```

Open http://127.0.0.1:8000. FastAPI serves both the API and the built dashboard.

Interactive API documentation is generated at http://127.0.0.1:8000/docs.

## Tests

```powershell
cd backend
.\.venv\Scripts\python.exe -m pytest
```

79 tests cover CSV validation (headers, units, bad numbers with line numbers, duplicates, ordering, encodings), the assessment rule at its boundaries (exactly 15.0 mm passes, a sample at exactly 50 Hz counts, 50.1 Hz does not, data that stops before 50 Hz is inconclusive), import behaviour (repeat imports add nothing, changed files update the same row, new folders are found, bad files are reported while others still import, removed files are kept for traceability), the difference curve (no extrapolation, estimated points flagged, largest change only at common samples, also through the API with two different frequency grids), the API (including that the part-picture endpoint refuses paths outside the input folder), and demand rules (origin is preserved, later revisions appear in the history, a passing result never resolves a demand, only one active demand per finding, also when reopening). One test checks the supplied files against hand-checked expected results and is skipped if `Inputs/` is not present.

## API

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/criterion` | The limit, assessed range and trend tolerance |
| POST | `/api/import` | Run the import; returns the per-file report |
| GET | `/api/import/files` | Every known source file and its import status |
| GET | `/api/projects` | Projects with each revision's summary, latest result, open demand count, first-to-latest trend |
| GET | `/api/revisions` | Revisions in natural order and the projects in each |
| GET | `/api/projects/{project}/revisions/{revision}` | One result: summary, reason, samples, source file |
| GET | `/api/projects/{project}/trace` | All revisions of a project with the change from the previous one |
| GET | `/api/projects/{project}/compare?base=&target=` | Both curves, the metric changes, and the difference curve between two revisions |
| GET | `/api/projects/{project}/image` | The part's picture (`<input folder>/<Project>.png`) if one exists, else 404; only files directly in the input folder are served |
| GET | `/api/demands?status=&project=&latest_status=&origin_revision=` | Filterable list of demands |
| POST | `/api/demands` | Create a demand: `{project, description, revision?}`; with `revision` it is raised from that finding |
| GET | `/api/demands/{id}` | One demand with origin, per-revision history, latest result and change log |
| PATCH | `/api/demands/{id}` | Update `description` and/or `status` (`Open`, `In Progress`, `Resolved`) |

Errors come back as `{"detail": "readable message"}` with status 400 (invalid request), 404 (unknown project, revision or demand), 409 (duplicate demand for the same finding, or an import already running) or 422 (invalid body).

## Project structure

```text
backend/
  app/
    config.py       criterion (15 mm, 0-50 Hz), paths, trend tolerance
    parsing.py      CSV validation and parsing (no database, no web)
    assessment.py   peak, pass/fail rule, trend (pure functions)
    models.py       database tables
    ingest.py       folder discovery and change-detecting import (CLI entry point)
    services.py     queries and demand rules used by the API
    difference.py   difference curve between two revisions (pure functions)
    schemas.py      request/response shapes
    main.py         FastAPI routes
    seed_demo.py    example demands
  tests/
frontend/
  src/
    api.js          every backend call
    format.js       number and unit formatting
    theme.js        light / dark / system theme
    styles.css      design tokens (colours, spacing, type) and all styles
    components/     charts (loaded on demand), badges, icons, menus, dialogs
    pages/          Overview, Imports, Project, Demands, Demand detail
```

## Configuration

| Variable | Default | Meaning |
|---|---|---|
| `SIM_INPUT_DIR` | `Inputs/` at the repo root | Folder containing the revision folders |
| `SIM_DATABASE_URL` | `sqlite:///backend/data/dashboard.db` | Any SQLAlchemy URL |

The review limit and range are in `backend/app/config.py`. Each stored result also records the limit and range it was judged against.

## Credits

- [Inter](https://rsms.me/inter/) by Rasmus Andersson, SIL Open Font License 1.1, bundled through the `@fontsource-variable/inter` package (served from this app, no external font request).
- Charts: [Recharts](https://recharts.org/) (MIT).
