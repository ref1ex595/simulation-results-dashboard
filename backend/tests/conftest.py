import os
import sys
from pathlib import Path

import pytest

BACKEND = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND))
# Keep the module-level app in app.main away from the real database during tests.
os.environ.setdefault("SIM_DATABASE_URL", "sqlite://")

from fastapi.testclient import TestClient  # noqa: E402

from app.db import init_db, make_engine  # noqa: E402
from app.main import create_app  # noqa: E402

HEADER = "Frequency [Hz],Magnitude [mm]\n"


def curve_csv(points) -> str:
    return HEADER + "".join(f"{f},{m}\n" for f, m in points)


# Small made-up curves (not the supplied data): one failing, one passing.
FAILING = [(5, 1.0), (30, 4.0), (38, 19.0), (45, 3.0), (60, 1.0), (200, 0.5)]
PASSING = [(5, 1.0), (30, 4.0), (38, 14.0), (45, 3.0), (60, 1.0), (200, 0.5)]
WORSE = [(5, 1.0), (30, 4.0), (38, 21.0), (45, 3.0), (60, 1.0), (200, 0.5)]


@pytest.fixture
def inputs(tmp_path):
    """A writable input folder; inputs.write('rev1', 'Bracket', points_or_text)."""
    root = tmp_path / "Inputs"
    root.mkdir()

    class Inputs:
        path = root

        def write(self, revision: str, project: str, content) -> Path:
            folder = root / revision
            folder.mkdir(exist_ok=True)
            target = folder / f"{project}.csv"
            text = content if isinstance(content, str) else curve_csv(content)
            target.write_text(text, encoding="utf-8", newline="")
            return target

    return Inputs()


@pytest.fixture
def session_factory(tmp_path):
    return init_db(make_engine(f"sqlite:///{(tmp_path / 'test.db').as_posix()}"))


@pytest.fixture
def client(tmp_path, inputs):
    app = create_app(database_url=f"sqlite:///{(tmp_path / 'api.db').as_posix()}",
                     input_dir=inputs.path, serve_frontend=False)
    with TestClient(app) as test_client:
        yield test_client
