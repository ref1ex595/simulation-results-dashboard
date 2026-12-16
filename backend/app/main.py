"""FastAPI application: HTTP routes only. Logic lives in services.py / ingest.py.

Run:  uvicorn app.main:app --reload     (from the backend folder)
Docs: http://127.0.0.1:8000/docs        (interactive, generated from the code)
"""

from __future__ import annotations

import threading
from pathlib import Path

from fastapi import Depends, FastAPI, HTTPException, Query, Request
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy.orm import Session

from . import schemas, services
from .config import REPO_ROOT, default_database_url, default_input_dir
from .db import init_db, make_engine
from .ingest import InputDirectoryError, sync


def create_app(database_url: str | None = None, input_dir: Path | None = None,
               serve_frontend: bool = True, frontend_dir: Path | None = None) -> FastAPI:
    app = FastAPI(
        title="Simulation Results Dashboard API",
        description="Frequency-response results imported from CSV, assessed against "
                    "15 mm within 0-50 Hz, with revision comparison and engineering demands.",
        version="1.0.0",
    )
    app.state.session_factory = init_db(make_engine(database_url or default_database_url()))
    app.state.input_dir = (input_dir or default_input_dir()).resolve()
    app.state.import_lock = threading.Lock()

    def get_session(request: Request):
        with request.app.state.session_factory() as session:
            yield session

    def handle(call):
        """Turn service errors into HTTP errors with readable messages."""
        try:
            return call()
        except services.NotFound as exc:
            raise HTTPException(404, str(exc))
        except services.Conflict as exc:
            raise HTTPException(409, str(exc))
        except services.InvalidRequest as exc:
            raise HTTPException(400, str(exc))

    @app.get("/api/health")
    def health():
        return {"status": "ok"}

    @app.get("/api/criterion", response_model=schemas.CriterionOut)
    def criterion():
        return services.criterion_out()

    # ----- import -----
    @app.post("/api/import", response_model=schemas.ImportReportOut)
    def run_import(request: Request, session: Session = Depends(get_session)):
        lock = request.app.state.import_lock
        if not lock.acquire(blocking=False):
            raise HTTPException(409, "An import is already running")
        try:
            report = sync(session, request.app.state.input_dir)
        except InputDirectoryError as exc:
            raise HTTPException(500, str(exc))
        finally:
            lock.release()
        return report.to_dict()

    @app.get("/api/import/files", response_model=list[schemas.SourceFileOut])
    def source_files(session: Session = Depends(get_session)):
        return services.list_source_files(session)

    # ----- projects, revisions, results -----
    @app.get("/api/projects", response_model=list[schemas.ProjectOverview])
    def projects(request: Request, session: Session = Depends(get_session)):
        return services.list_projects(session, request.app.state.input_dir)

    @app.get("/api/projects/{project}/image", include_in_schema=False)
    def project_image(project: str, request: Request, session: Session = Depends(get_session)):
        # Only known projects, only <input folder>/<name>.png: a request cannot reach any other file.
        handle(lambda: services.get_project(session, project))
        path = services.project_image(request.app.state.input_dir, project)
        if path is None:
            raise HTTPException(404, f"No picture for project '{project}'")
        return FileResponse(path, media_type="image/png", headers={"Cache-Control": "no-cache"})

    @app.get("/api/revisions", response_model=list[schemas.RevisionOut])
    def revisions(session: Session = Depends(get_session)):
        return services.list_revisions(session)

    @app.get("/api/projects/{project}/revisions/{revision}", response_model=schemas.ResultDetail)
    def result(project: str, revision: str, session: Session = Depends(get_session)):
        return handle(lambda: services.detail(services.get_result(session, project, revision)))

    @app.get("/api/projects/{project}/trace", response_model=list[schemas.TraceEntry])
    def trace(project: str, session: Session = Depends(get_session)):
        return handle(lambda: services.trace(session, project))

    @app.get("/api/projects/{project}/compare", response_model=schemas.Comparison)
    def compare(project: str, base: str = Query(..., description="revision name, e.g. rev1"),
                target: str = Query(..., description="revision name, e.g. rev2"),
                session: Session = Depends(get_session)):
        return handle(lambda: services.compare(session, project, base, target))

    # ----- demands -----
    @app.get("/api/demands", response_model=list[schemas.DemandOut])
    def demands(status: schemas.DemandStatus | None = None, project: str | None = None,
                latest_status: schemas.ResultStatus | None = Query(None, description="PASS, FAIL or INCONCLUSIVE"),
                origin_revision: str | None = None,
                session: Session = Depends(get_session)):
        return services.list_demands(session, status, project, latest_status, origin_revision)

    @app.post("/api/demands", response_model=schemas.DemandOut, status_code=201)
    def create_demand(body: schemas.DemandCreate, session: Session = Depends(get_session)):
        return handle(lambda: services.create_demand(session, body))

    @app.get("/api/demands/{demand_id}", response_model=schemas.DemandOut)
    def demand(demand_id: int, session: Session = Depends(get_session)):
        return handle(lambda: services.get_demand(session, demand_id))

    @app.patch("/api/demands/{demand_id}", response_model=schemas.DemandOut)
    def update_demand(demand_id: int, body: schemas.DemandUpdate, session: Session = Depends(get_session)):
        return handle(lambda: services.update_demand(session, demand_id, body))

    # ----- built frontend (optional): one server for the demo after `npm run build` -----
    dist = frontend_dir or REPO_ROOT / "frontend" / "dist"
    # Only a complete build is served: a half-written or emptied dist folder (a build that stopped
    # midway) used to crash the whole server at start-up, API included.
    if serve_frontend and (dist / "index.html").is_file() and (dist / "assets").is_dir():
        app.mount("/assets", StaticFiles(directory=dist / "assets"), name="assets")

        @app.get("/{path:path}", include_in_schema=False)
        def spa(path: str):
            if path == "api" or path.startswith("api/"):
                raise HTTPException(404, "Unknown API route")
            # no-cache: the browser must check for a newer page after every rebuild
            # (the hashed files in /assets can be cached; index.html points at the current ones).
            return FileResponse(dist / "index.html", headers={"Cache-Control": "no-cache"})

    return app


app = create_app()
