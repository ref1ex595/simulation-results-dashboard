from sqlalchemy import select

from app.ingest import sync
from app.models import Demand
from app.seed_demo import seed

from conftest import FAILING, PASSING


def test_seed_makes_one_demand_per_failing_component_and_is_repeatable(inputs, session_factory):
    inputs.write("rev1", "Bracket", FAILING)
    inputs.write("rev1", "Lens", FAILING)
    inputs.write("rev1", "Housing", PASSING)
    inputs.write("rev2", "Bracket", PASSING)
    with session_factory() as s:
        sync(s, inputs.path)
        seed(s)
        seed(s)  # second run must not duplicate
        demands = list(s.scalars(select(Demand)))
        assert sorted(d.project.name for d in demands) == ["Bracket", "Lens"]
        assert all(d.origin_revision_name == "rev1" for d in demands)
