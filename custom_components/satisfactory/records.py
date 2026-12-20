"""Two-peer saved objects. A deletion stays in the journal until both sides see it."""

from __future__ import annotations

import json
import math
import re
import uuid

KINDS = ("marker", "area", "group", "plan")
SIDES = ("ha", "mcp")


def validate(kind, value):
    if kind not in KINDS:
        raise ValueError("Unknown record kind")
    if value is None:
        return
    if not isinstance(value, dict) or len(json.dumps(value, allow_nan=False)) > 65536:
        raise ValueError("Invalid record")
    if (
        not isinstance(value.get("name"), str)
        or not 0 < len(value["name"].strip()) <= 100
    ):
        raise ValueError("Enter a name")

    def point(p, n):
        return (
            isinstance(p, list)
            and len(p) == n
            and all(
                type(x) in (int, float) and math.isfinite(x) and abs(x) <= 2_000_000
                for x in p
            )
        )

    if kind == "group":
        ids = value.get("ids")
        if (
            not isinstance(ids, list)
            or not ids
            or len(ids) > 1000
            or any(not isinstance(x, str) or not x or len(x) > 500 for x in ids)
            or len(set(ids)) != len(ids)
        ):
            raise ValueError("Select unique equipment IDs")
    if kind == "area":
        points = value.get("points", [])
        if not 3 <= len(points) <= 500 or not all(point(p, 2) for p in points):
            raise ValueError("Draw a polygon with at least three points")
        if not point(
            [value.get("min", -2000000), value.get("max", 2000000)], 2
        ) or value.get("min", -2000000) > value.get("max", 2000000):
            raise ValueError("Check altitude range")
    if kind == "marker":
        if (
            not point(value.get("p"), 3)
            or not re.fullmatch("#[0-9a-fA-F]{6}", str(value.get("color", "")))
            or type(value.get("icon")) is not int
        ):
            raise ValueError("Invalid marker")
        if any(
            not isinstance(value.get(k, ""), str) for k in ("category", "description")
        ):
            raise ValueError("Invalid text")
    if kind == "plan" and not isinstance(value.get("settings"), dict):
        raise ValueError("Missing plan inputs")


def merge(local, remote):
    """Union revisions, retaining concurrent heads. Replaying an exchange is harmless."""
    result = dict(local)
    for key, remote_versions in remote.items():
        if (
            not re.fullmatch(r"[0-9a-f]{32}", key)
            or not isinstance(remote_versions, list)
            or not 1 <= len(remote_versions) <= 2
        ):
            raise ValueError("Invalid identity")
        versions = {}
        for v in local.get(key, []) + remote_versions:
            if (
                set(v) != {"clock", "kind", "value", "origin"}
                or v["origin"] not in SIDES
            ):
                raise ValueError("Invalid revision")
            validate(v["kind"], v["value"])
            c = tuple(v["clock"])
            if len(c) != 2 or not all(type(x) is int and 0 <= x < 2**53 for x in c):
                raise ValueError("Bad clock")
            if c in versions and versions[c] != v:
                raise ValueError("Revision collision. Verify the paired world.")
            versions[c] = v
        if len({v["kind"] for v in versions.values()}) != 1:
            raise ValueError("Record kind changed")
        result[key] = [
            versions[c]
            for c in sorted(versions)
            if not any(c != d and c[0] <= d[0] and c[1] <= d[1] for d in versions)
        ]
        if len(result[key]) > 2:
            raise ValueError("Unexpected peer")
    return result


def edit(records, side, kind, value, key=None, expected=None, resolve=False):
    validate(kind, value)
    if key is None:
        if value is None:
            raise ValueError("Missing record")
        key = uuid.uuid4().hex
    elif key not in records:
        raise ValueError("Record no longer exists")
    previous = records.get(key, [])
    if [v["clock"] for v in previous] != (expected or []) or (
        len(previous) > 1 and not resolve
    ):
        raise ValueError("Record changed. Review both versions.")
    clock = [max((v["clock"][i] for v in previous), default=0) for i in range(2)]
    clock[SIDES.index(side)] += 1
    v = {"clock": clock, "kind": kind, "value": value, "origin": side}
    return merge(records, {key: [v]}), key


def active(records, kind=None):
    return [
        {
            "id": key,
            "version": [v["clock"]],
            "kind": v["kind"],
            "origin": v["origin"],
            **{
                k: x
                for k, x in v["value"].items()
                if k not in ("version", "kind", "origin", "id")
            },
        }
        for key, versions in records.items()
        if len(versions) == 1
        and (v := versions[0])["value"] is not None
        and (kind is None or v["kind"] == kind)
    ]


def contains(area, p):
    if not p or not area.get("min", -2000000) <= p[2] <= area.get("max", 2000000):
        return False
    inside = False
    prev = area["points"][-1]
    for x, y in area["points"]:
        u, v = prev
        if (y > p[1]) != (v > p[1]) and p[0] < (u - x) * (p[1] - y) / (v - y) + x:
            inside = not inside
        prev = x, y
    return inside
