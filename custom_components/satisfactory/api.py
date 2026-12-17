"""Async API clients. Native and FRM authentication are strictly separate."""

import asyncio
from math import isfinite

import aiohttp
from yarl import URL


class APIError(Exception):
    """An endpoint did not return usable data."""


class AuthenticationError(APIError):
    """Credentials were missing or rejected."""


class NotReady(APIError):
    """The game is still loading."""


async def _json(session, method, url, **kwargs):
    try:
        async with asyncio.timeout(20):
            async with session.request(
                method, url, allow_redirects=False, **kwargs
            ) as resp:
                if resp.status in (401, 403):
                    raise AuthenticationError("Authentication rejected")
                if 300 <= resp.status < 400:
                    raise APIError("Unexpected redirect")
                if (
                    resp.status == 503 or resp.content_type == "text/plain"
                ) and "world not ready" in (await resp.text()).lower():
                    raise NotReady("World not ready")
                if resp.status == 400 and method == "POST" and url.path == "/api/v1":
                    message = (await resp.text()).lower()
                    if any(word in message for word in ("token", "auth", "password")):
                        raise AuthenticationError("Native login rejected")
                resp.raise_for_status()
                result = await resp.json(content_type=None)
    except (aiohttp.ClientError, TimeoutError, ValueError) as exc:
        raise APIError("Request failed") from exc
    if isinstance(result, dict) and "errorCode" in result:
        code = str(result["errorCode"]).lower()
        if "token" in code or "auth" in code or "password" in code:
            raise AuthenticationError("Authentication rejected")
        raise APIError("Server returned an error")
    return result


class ServerClient:
    """Use a client-level bearer token until the server rejects it."""

    def __init__(self, session, host, port, password, verify_ssl):
        self.session = session
        self.url = URL.build(scheme="https", host=host, port=port, path="/api/v1")
        self.password = password
        self.verify_ssl = verify_ssl
        self.token = None

    async def _request(self, function, data=None):
        result = await _json(
            self.session,
            "POST",
            self.url,
            json={"function": function, "data": data or {}},
            headers={"Authorization": "Bearer " + self.token} if self.token else {},
            ssl=self.verify_ssl,
        )
        if not isinstance(result, dict) or not isinstance(result.get("data"), dict):
            raise APIError("Invalid native response")
        return result["data"]

    async def _login(self):
        self.token = None
        data = {"minimumPrivilegeLevel": "Client"}
        if self.password:
            data["password"] = self.password
        login = await self._request(
            "PasswordLogin" if self.password else "PasswordlessLogin", data
        )
        token = login.get("authenticationToken")
        if not isinstance(token, str) or not token:
            raise AuthenticationError("Missing client token")
        self.token = token

    async def state(self):
        if not self.token:
            await self._login()
        try:
            result = await self._request("QueryServerState")
        except AuthenticationError:
            await self._login()
            result = await self._request("QueryServerState")
        state = result.get("serverGameState")
        if not isinstance(state, dict):
            raise APIError("Invalid game state")
        return state


class FRMClient:
    """API client for FRM's LAN web server."""

    def __init__(self, session, host, port, token):
        self.session = session
        self.base = URL.build(scheme="http", host=host, port=port)
        self.token = token.strip() if token else ""
        self._slots = asyncio.Semaphore(4)

    async def rows(self, endpoint):
        async with self._slots:
            result = await _json(self.session, "GET", self.base / endpoint)
        if endpoint == "getSessionInfo" and isinstance(result, dict):
            result = [result]
        if not isinstance(result, list) or not all(isinstance(x, dict) for x in result):
            raise APIError("Expected a list of records")
        if endpoint == "getSessionInfo" and (
            not result or not result[0].get("SessionName")
        ):
            raise NotReady("No loaded world")
        if endpoint in {
            "getFactory",
            "getExtractor",
            "getGenerators",
            "getSwitches",
            "getPipes",
        } and any(r.get("ID") in (None, "") for r in result):
            raise APIError("Missing object identifier")
        if endpoint == "getPower" and any(
            "CircuitGroupID" not in r and "CircuitID" not in r for r in result
        ):
            raise APIError("Missing power circuit ID")
        if endpoint == "getProdStats" and any(
            not (r.get("ClassName") or r.get("Name")) for r in result
        ):
            raise APIError("Missing product identifier")
        return result

    async def write(self, endpoint, payload):
        if not self.token:
            raise AuthenticationError("Set the FRM control token first")
        result = await _json(
            self.session,
            "POST",
            self.base / endpoint,
            headers={"X-FRM-Authorization": self.token},
            json=payload,
        )
        return result if isinstance(result, list) else [result]

    async def change(self, endpoint, ids, field, value):
        """Require confirmation of each individual control, including group writes."""
        if not ids:
            raise APIError("No targets")
        payload = [{"ID": key, field: value} for key in ids]
        result = await self.write(endpoint, payload if len(payload) > 1 else payload[0])
        key = field.capitalize()
        done = {
            str(r.get("ID"))
            for r in result
            if isinstance(r, dict) and r.get(key) == value
        }
        if missing := set(ids) - done:
            raise APIError(f"FRM did not confirm {len(missing)} change(s)")

    async def ping(self, x, y, z):
        if not all(isfinite(v) and abs(v) <= 2_000_000 for v in (x, y, z)):
            raise APIError("Invalid position")
        result = await self.write("createPing", {"x": x, "y": y, "z": z})
        if any(isinstance(row, dict) and row.get("error") for row in result):
            raise APIError("FRM rejected the ping. Check that a player is connected.")
