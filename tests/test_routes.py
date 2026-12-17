"""Map transport geometry and topology using FRM-shaped snapshots."""

from custom_components.satisfactory.web import markers


def segment(uid, a, b, **extra):
    return {
        "ID": uid,
        "location0": [a, 0, 0],
        "location1": [b, 0, 0],
        "Length": abs(a - b),
        **extra,
    }


def test_direct_belt_runs_are_stable_and_do_not_cross_splitters():
    rows = [
        segment("z", 0, 100, ConnectedTo1="a", ItemsPerMinute=60),
        segment(
            "a",
            100,
            200,
            ConnectedTo0="z",
            ConnectedTo1="splitter",
            SplineData=[{"x": 200, "y": 0}, {"x": 140, "y": 30}, {"x": 100, "y": 0}],
        ),
        segment("b", 200, 300, ConnectedTo0="splitter"),
        segment("c", 200, 400, ConnectedTo0="splitter"),
    ]
    lines = markers(rows, "Belts")
    assert lines == markers(reversed(rows), "Belts")
    assert [(o["id"], o["run"]) for o in lines] == [
        ("z", 0),
        ("a", 0),
        ("b", 1),
        ("c", 2),
    ]
    assert all(o["direction"] == 1 for o in lines)
    assert lines[0]["ItemsPerMinute"] == 60
    assert lines[1]["path"] == [[100, 0, 0], [140, 30, 0], [200, 0, 0]]
    assert "splitter" not in str(lines)


def test_legacy_belts_use_only_unambiguous_3d_joins():
    rows = [
        segment("a", 0, 100),
        segment("b", 100, 200),
        segment("c", 200, 300, location0=[200, 0, 800]),
        segment("d", 300, 400, Connected0=False),
        segment("e", 400, 500, ConnectedTo0=""),
        segment("f", 500, 600),
        segment("g", 500, 700),
    ]
    assert [o["run"] for o in markers(rows, "Belts")] == [0, 0, 1, 2, 3, 4, 5]
    assert all("run" not in o for o in markers(rows, "Rails"))


def test_pipe_direction_across_reversed_pieces_and_boundaries():
    rows = [
        segment("a", 0, 100, ConnectedType0="Consumer", ConnectedTo1="b"),
        segment("b", 200, 100, ConnectedTo1="a", ConnectedTo0="c"),
        segment("c", 200, 300, ConnectedTo0="b", ConnectedType1="Producer"),
        segment("d", 300, 400, ConnectedTo0="junction", ConnectedType0="Any"),
    ]
    lines = markers([dict(r, Flow=14, PipeNetworkID=0) for r in rows], "Pipes")
    assert [o["direction"] for o in lines] == [-1, -1, -1, 0]
    assert [o["run"] for o in lines] == [0, 0, 0, 1]
    assert lines[1]["path"] == [[100, 0, 0], [200, 0, 0]]
    assert lines[1]["Flow"] == 14
    rows[2]["ConnectedType1"] = "Consumer"
    assert all(o["direction"] == 0 for o in markers(rows, "Pipes"))


def test_loops_and_explicit_direction():
    rows = [
        segment("a", 0, 100, ConnectedTo0="b", ConnectedTo1="b", FlowDirection=1),
        segment("b", 100, 0, ConnectedTo0="a", ConnectedTo1="a", Flow=-20),
    ]
    assert [(o["run"], o["direction"]) for o in markers(rows, "Pipes")] == [
        (0, 1),
        (0, -1),
    ]
    assert [o["run"] for o in markers(rows, "Belts")] == [0, 0]


def test_incomplete_paths_and_unknown_flow():
    rows = [
        segment("a", 0, 100, SplineData=[{"x": 20, "y": 0}]),
        {"ID": "b", "location": [20, 30], "ConnectedTo0": "machine"},
    ]
    point, line = markers(rows, "Pipes")
    assert point == {"id": "b", "name": "", "p": [20, 30, 0]}
    assert line["path"] == [[0, 0, 0], [100, 0, 0]]
    assert line["direction"] == 0
