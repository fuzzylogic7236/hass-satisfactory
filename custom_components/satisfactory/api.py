"""Clients for the dedicated server and Ficsit Remote Monitoring APIs."""

import asyncio

import aiohttp
from yarl import URL


class APIError(Exception):
    """An API request failed."""


class ServerClient:
    """Satisfactory dedicated server HTTPS API."""

    def __init__(self, session, host, port, password, verify_ssl):
        self.session = session
        self.url = URL.build(scheme="https", host=host, port=port, path="/api/v1")
        self.password = password
        self.verify_ssl = verify_ssl
        self.token = None

    async def _request(self, function, data=None):
        headers = {"Authorization": "Bearer " + self.token} if self.token else {}
        try:
            async with asyncio.timeout(10):
                async with self.session.post(
                    self.url,
                    json={"function": function, "data": data or {}},
                    headers=headers,
                    ssl=self.verify_ssl,
                ) as response:
                    response.raise_for_status()
                    result = await response.json(content_type=None)
            if not isinstance(result, dict) or "errorCode" in result:
                raise APIError("Dedicated server returned an API error")
            return result.get("data", {})
        except (aiohttp.ClientError, asyncio.TimeoutError, ValueError) as err:
            raise APIError("Dedicated server request failed") from err

    async def state(self):
        # Tokens may expire, so obtain a fresh one on each poll.
        self.token = None
        function = "PasswordLogin" if self.password else "PasswordlessLogin"
        data = {"minimumPrivilegeLevel": "Client"}
        if self.password:
            data["password"] = self.password
        login = await self._request(function, data)
        try:
            self.token = login["authenticationToken"]
            if not isinstance(self.token, str) or not self.token:
                raise APIError("Unexpected dedicated server response")
            state = (await self._request("QueryServerState"))["serverGameState"]
            if not isinstance(state, dict):
                raise APIError("Unexpected dedicated server response")
            return state
        except (KeyError, TypeError) as err:
            raise APIError("Unexpected dedicated server response") from err


class FRMClient:
    """Ficsit Remote Monitoring HTTP API."""

    def __init__(self, session, host, port, token):
        self.session = session
        self.base = URL.build(scheme="http", host=host, port=port)
        self.headers = {"X-FRM-Authorization": token} if token else {}

    async def request(self, endpoint, data=None):
        try:
            async with asyncio.timeout(10):
                async with self.session.request(
                    "POST" if data is not None else "GET",
                    self.base / endpoint,
                    json=data,
                    headers=self.headers,
                ) as response:
                    response.raise_for_status()
                    return await response.json(content_type=None)
        except (aiohttp.ClientError, asyncio.TimeoutError, ValueError) as err:
            raise APIError("FRM request failed") from err
