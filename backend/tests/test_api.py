from conftest import FAILING, PASSING, WORSE, curve_csv


def setup_three_revisions(inputs, client):
    """Bracket: rev1 FAIL (19), rev2 FAIL worse (21), rev3 PASS (14)."""
    inputs.write("rev1", "Bracket", FAILING)
    inputs.write("rev2", "Bracket", WORSE)
    inputs.write("rev3", "Bracket", PASSING)
    report = client.post("/api/import").json()
    assert report["counts"]["created"] == 3


def test_projects_and_revisions(inputs, client):
    setup_three_revisions(inputs, client)
    projects = client.get("/api/projects").json()
    assert [p["name"] for p in projects] == ["Bracket"]
    assert [r["revision"] for r in projects[0]["revisions"]] == ["rev1", "rev2", "rev3"]
    assert projects[0]["latest"]["status"] == "PASS"
    assert projects[0]["first_to_latest_delta_mm"] == -5.0
    assert projects[0]["first_to_latest_trend"] == "improved"
    assert client.get("/api/revisions").json()[0] == {"name": "rev1", "projects": ["Bracket"]}


def test_result_detail_has_samples_summary_and_criterion(inputs, client):
    setup_three_revisions(inputs, client)
    r = client.get("/api/projects/Bracket/revisions/rev1").json()
    assert (r["status"], r["peak_magnitude_mm"], r["peak_frequency_hz"]) == ("FAIL", 19.0, 38.0)
    assert (r["limit_mm"], r["range_min_hz"], r["range_max_hz"]) == (15.0, 0.0, 50.0)
    assert len(r["samples"]) == len(FAILING)
    assert r["source_file"] == "rev1/Bracket.csv"


def test_unknown_project_or_revision_is_404(inputs, client):
    setup_three_revisions(inputs, client)
    assert client.get("/api/projects/Nope/revisions/rev1").status_code == 404
    assert client.get("/api/projects/Bracket/revisions/rev9").status_code == 404


def test_compare_reports_deltas_and_frequency_grid_difference(inputs, client):
    setup_three_revisions(inputs, client)
    inputs.write("rev4", "Bracket", [(5, 1.0), (37.8, 12.0), (60, 1.0), (200, 0.5)])
    client.post("/api/import")
    c = client.get("/api/projects/Bracket/compare", params={"base": "rev1", "target": "rev3"}).json()
    assert c["delta_peak_mm"] == -5.0 and c["trend"] == "improved"
    assert c["status_change"] == "FAIL -> PASS" and c["same_frequency_grid"] is True
    c2 = client.get("/api/projects/Bracket/compare", params={"base": "rev3", "target": "rev4"}).json()
    assert c2["same_frequency_grid"] is False and "37.8" in c2["note"]
    assert c2["peak_frequency_shift_hz"] == -0.2
    assert client.get("/api/projects/Bracket/compare", params={"base": "rev1", "target": "rev1"}).status_code == 400


def test_trace_shows_trend_between_consecutive_revisions(inputs, client):
    setup_three_revisions(inputs, client)
    t = client.get("/api/projects/Bracket/trace").json()
    assert [e["trend"] for e in t] == ["not comparable", "degraded", "improved"]
    assert [e["delta_peak_mm"] for e in t] == [None, 2.0, -7.0]
    assert t[2]["status_change"] == "FAIL -> PASS"


def test_demand_from_failed_finding_tracks_later_revisions(inputs, client):
    setup_three_revisions(inputs, client)
    resp = client.post("/api/demands", json={"project": "Bracket", "revision": "rev1",
                                             "description": "Stiffen the bracket around 38 Hz"})
    assert resp.status_code == 201
    d = resp.json()
    assert d["status"] == "Open" and d["origin_type"] == "finding"
    o = d["origin"]
    assert (o["revision"], o["value_mm"], o["frequency_hz"], o["limit_mm"], o["status"]) == ("rev1", 19.0, 38.0, 15.0, "FAIL")
    assert [h["revision"] for h in d["history"]] == ["rev1", "rev2", "rev3"]
    assert d["history"][0]["is_origin"] is True
    assert [h["trend_vs_origin"] for h in d["history"]] == ["unchanged", "degraded", "improved"]
    # Latest result passes, but the demand is NOT resolved automatically
    assert d["latest"]["revision"] == "rev3" and d["latest"]["status"] == "PASS"
    assert d["status"] == "Open"


def test_new_revision_updates_latest_but_not_the_status_or_origin(inputs, client):
    setup_three_revisions(inputs, client)
    demand_id = client.post("/api/demands", json={"project": "Bracket", "revision": "rev1",
                                                  "description": "Investigate 38 Hz mode"}).json()["id"]
    inputs.write("rev4", "Bracket", [(5, 1.0), (38, 9.0), (60, 1.0), (200, 0.5)])
    client.post("/api/import")
    d = client.get(f"/api/demands/{demand_id}").json()
    assert d["latest"]["revision"] == "rev4" and d["latest"]["peak_magnitude_mm"] == 9.0
    assert d["status"] == "Open"
    assert d["origin"]["revision"] == "rev1" and d["origin"]["value_mm"] == 19.0


def test_origin_snapshot_survives_reimport_of_changed_origin_file(inputs, client):
    setup_three_revisions(inputs, client)
    demand_id = client.post("/api/demands", json={"project": "Bracket", "revision": "rev1",
                                                  "description": "Investigate 38 Hz mode"}).json()["id"]
    inputs.write("rev1", "Bracket", [(5, 1.0), (38, 17.0), (60, 1.0), (200, 0.5)])
    assert client.post("/api/import").json()["counts"]["updated"] == 1
    d = client.get(f"/api/demands/{demand_id}").json()
    assert d["origin"]["value_mm"] == 19.0           # what the engineer saw when raising it
    assert d["origin"]["source_changed_since"] is True
    assert d["history"][0]["peak_magnitude_mm"] == 17.0  # what the file says now


def test_update_description_and_status_records_events(inputs, client):
    setup_three_revisions(inputs, client)
    demand_id = client.post("/api/demands", json={"project": "Bracket", "revision": "rev1",
                                                  "description": "Investigate 38 Hz mode"}).json()["id"]
    d = client.patch(f"/api/demands/{demand_id}", json={"status": "In Progress"}).json()
    assert d["status"] == "In Progress"
    d = client.patch(f"/api/demands/{demand_id}",
                     json={"status": "Resolved", "description": "Rib added in rev3; confirmed"}).json()
    assert d["status"] == "Resolved" and d["description"].startswith("Rib added")
    assert sorted(e["field"] for e in d["events"]) == ["created", "description", "status", "status"]
    status_events = [(e["old_value"], e["new_value"]) for e in d["events"] if e["field"] == "status"]
    assert status_events == [("Open", "In Progress"), ("In Progress", "Resolved")]


def test_invalid_demand_requests(inputs, client):
    setup_three_revisions(inputs, client)
    base = {"project": "Bracket", "description": "Check it"}
    assert client.post("/api/demands", json={**base, "revision": "rev3"}).status_code == 400  # rev3 passes
    assert client.post("/api/demands", json={**base, "revision": "rev1"}).status_code == 201
    assert client.post("/api/demands", json={**base, "revision": "rev1"}).status_code == 409  # duplicate
    assert client.post("/api/demands", json={**base, "project": "Nope"}).status_code == 404
    assert client.post("/api/demands", json={"project": "Bracket", "description": ""}).status_code == 422
    assert client.patch("/api/demands/1", json={"status": "Done"}).status_code == 422
    assert client.patch("/api/demands/1", json={}).status_code == 400
    assert client.patch("/api/demands/999", json={"status": "Open"}).status_code == 404


def test_manual_demand_shows_all_revisions(inputs, client):
    setup_three_revisions(inputs, client)
    d = client.post("/api/demands", json={"project": "Bracket", "description": "Review mounting points"}).json()
    assert d["origin_type"] == "manual" and d["origin"] is None
    assert [h["revision"] for h in d["history"]] == ["rev1", "rev2", "rev3"]


def test_demand_filters(inputs, client):
    setup_three_revisions(inputs, client)
    inputs.write("rev1", "Lens", FAILING)
    client.post("/api/import")
    client.post("/api/demands", json={"project": "Bracket", "revision": "rev1", "description": "Bracket issue"})
    lens = client.post("/api/demands", json={"project": "Lens", "revision": "rev1", "description": "Lens issue"}).json()
    client.patch(f"/api/demands/{lens['id']}", json={"status": "In Progress"})

    def ids(**params):
        return [d["project"] for d in client.get("/api/demands", params=params).json()]

    assert ids() == ["Bracket", "Lens"]
    assert ids(status="Open") == ["Bracket"]
    assert ids(project="Lens") == ["Lens"]
    assert ids(latest_status="PASS") == ["Bracket"]  # Bracket rev3 passes; Lens only has rev1 (FAIL)
    assert client.get("/api/demands", params={"status": "Bogus"}).status_code == 422


def test_import_endpoint_reports_failures(inputs, client):
    inputs.write("rev1", "Bracket", "Frequency [Hz],Magnitude [m]\n1,1\n2,2\n")
    report = client.post("/api/import").json()
    assert report["counts"]["failed"] == 1
    assert "expected [mm]" in report["files"][0]["problems"][0]
    files = client.get("/api/import/files").json()
    assert files[0]["status"] == "error"


def test_inconclusive_result_is_not_a_pass(inputs, client):
    inputs.write("rev1", "Short", curve_csv([(5, 1.0), (30, 2.0)]))
    client.post("/api/import")
    r = client.get("/api/projects/Short/revisions/rev1").json()
    assert r["status"] == "INCONCLUSIVE"
    # It can still be raised as a demand, since it has not passed
    resp = client.post("/api/demands", json={"project": "Short", "revision": "rev1", "description": "Extend sweep"})
    assert resp.status_code == 201
