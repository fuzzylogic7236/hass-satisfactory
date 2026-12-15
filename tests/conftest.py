"""These unrelated native extensions are unavailable on the Windows test host."""

import sys
from unittest.mock import MagicMock

if sys.platform == "win32":
    for package in (
        "sentence_stream",
        "aiohttp_asyncmdnsresolver.api",
        "zeroconf",
        "homeassistant.components.zeroconf",
    ):
        sys.modules.setdefault(package, MagicMock())
