"""Direct belt and pipe runs for the map. Keep FRM connection IDs server-side."""

from collections import defaultdict
from math import dist

from .metrics import number


def _links(tracks, belts):
    """Pair ports, never shared machine IDs, line crossings or entire fluid networks."""
    ids = {obj["id"]: i for i, (obj, _) in enumerate(tracks) if obj["id"]}
    links = {}
    legacy = defaultdict(list)
    for i, (obj, row) in enumerate(tracks):
        for end in (0, 1):
            if (i, end) in links or row.get(f"Connected{end}") is False:
                continue
            target = row.get(f"ConnectedTo{end}")
            point = obj["path"][-end]
            if target is None:
                # Older FRM builds lack peer IDs. Require an exact 3D endpoint pair.
                legacy[tuple(point)].append((i, end))
                continue
            j = ids.get(str(target))
            if j is None or i == j:
                continue
            peer, other = tracks[j]
            candidates = [
                side
                for side in (0, 1)
                if (j, side) not in links
                and other.get(f"Connected{side}") is not False
                and (not belts or end != side)
                and str(other.get(f"ConnectedTo{side}", obj["id"])) == obj["id"]
            ]
            if candidates:
                side = min(candidates, key=lambda s: dist(point, peer["path"][-s]))
                links[i, end] = (j, side)
                links[j, side] = (i, end)
    for ends in legacy.values():
        if len(ends) != 2 or any(port in links for port in ends):
            continue
        a, b = ends
        if a[0] != b[0] and (not belts or a[1] != b[1]):
            links[a], links[b] = b, a
    return links


def _runs(tracks, links):
    """Traverse from an open end, or a deterministic starting point on a loop."""
    seen = set()
    for seed in range(len(tracks)):
        if seed in seen:
            continue
        i, end = seed, 0
        while (i, end) in links:
            i, side = links[i, end]
            end = 1 - side
            if i == seed:
                break
        run = []
        while i not in seen:
            seen.add(i)
            obj, row = tracks[i]
            if end:
                obj["path"].reverse()
            run.append((obj, row, end))
            if (i, 1 - end) not in links:
                break
            i, end = links[i, 1 - end]
        yield run


def _pipe_direction(run):
    # FRM reports FlowThrough, not the game's separate FlowDirection. Only
    # infer direction when all producer/consumer ports along the run agree.
    signs = set()
    for _, row, start in run:
        for end, sign in ((start, 1), (1 - start, -1)):
            role = row.get(f"ConnectedType{end}")
            if role == "Producer":
                signs.add(sign)
            elif role == "Consumer":
                signs.add(-sign)
    return signs.pop() if len(signs) == 1 else 0


def transport_routes(tracks, belts):
    """Emit segments in path order so arrows travel across joins without resetting."""
    tracks.sort(key=lambda pair: (pair[0]["id"], pair[0]["path"][0]))
    for index, run in enumerate(_runs(tracks, _links(tracks, belts))):
        direction = 1 if belts else _pipe_direction(run)
        for obj, row, start in run:
            obj["run"] = index
            if (length := number(row.get("Length"))) is not None:
                obj["Length"] = length
            if belts:
                if (speed := number(row.get("ItemsPerMinute"))) is not None:
                    obj["ItemsPerMinute"] = speed
                obj["direction"] = 1
            else:
                flow = number(row.get("Flow"))
                explicit = number(row.get("FlowDirection"))
                if explicit not in (-1, 1) and flow is not None and flow < 0:
                    explicit = -1
                if explicit in (-1, 1):
                    obj["direction"] = -explicit if start else explicit
                else:
                    obj["direction"] = direction
            yield obj
