"""Minimal async client for an MCP server over the Streamable HTTP transport."""

from __future__ import annotations

import asyncio
import itertools
import json
import time
from typing import Any

import httpx

PROTOCOL_VERSION = "2025-03-26"
CLIENT_INFO = {"name": "nse-mcp-dashboard", "version": "0.1.0"}
SESSION_HEADER = "mcp-session-id"


class McpError(Exception):
    """Base class for upstream MCP failures."""


class McpTransportError(McpError):
    """The MCP server could not be reached or returned an unusable response."""


class McpTimeoutError(McpTransportError):
    pass


class McpSessionExpiredError(McpTransportError):
    pass


class McpRpcError(McpError):
    """The MCP server answered with a JSON-RPC error object."""

    def __init__(self, code: int, message: str, data: Any = None):
        super().__init__(message)
        self.code = code
        self.message = message
        self.data = data


class McpToolError(McpError):
    """The tool ran but reported isError=true."""


async def _read_sse(response: httpx.Response, request_id: int) -> dict[str, Any]:
    """Return the JSON-RPC response matching request_id as soon as its SSE event arrives."""
    data_lines: list[str] = []
    async for line in response.aiter_lines():
        if line.startswith("data:"):
            data_lines.append(line[5:].lstrip(" "))
        elif not line.strip() and data_lines:
            message = _sse_message(data_lines)
            data_lines = []
            if message is not None and message.get("id") == request_id:
                return message
    message = _sse_message(data_lines) if data_lines else None
    if message is not None and message.get("id") == request_id:
        return message
    raise McpTransportError("MCP server stream ended without a response")


def _sse_message(data_lines: list[str]) -> dict[str, Any] | None:
    try:
        message = json.loads("\n".join(data_lines))
    except json.JSONDecodeError:
        return None
    return message if isinstance(message, dict) else None


def _decode_content(result: dict[str, Any]) -> Any:
    """Turn a tools/call result into plain data: JSON when possible, else text."""
    if result.get("structuredContent") is not None:
        return result["structuredContent"]
    texts = [c.get("text", "") for c in result.get("content", []) if c.get("type") == "text"]
    if not texts:
        return result.get("content", [])
    decoded = []
    for text in texts:
        try:
            decoded.append(json.loads(text))
        except json.JSONDecodeError:
            decoded.append(text)
    return decoded[0] if len(decoded) == 1 else decoded


class McpClient:
    def __init__(
        self,
        url: str,
        *,
        timeout: float = 30.0,
        tools_cache_seconds: float = 600.0,
        transport: httpx.AsyncBaseTransport | None = None,
    ):
        self._url = url
        self._http = httpx.AsyncClient(timeout=timeout, transport=transport)
        self._ids = itertools.count(1)
        self._init_lock = asyncio.Lock()
        self._tools_lock = asyncio.Lock()
        self._initialized = False
        self._negotiated = False
        self._session_id: str | None = None
        self._protocol_version = PROTOCOL_VERSION
        self.server_info: dict[str, Any] = {}
        self.instructions: str | None = None
        self._tools_cache_seconds = tools_cache_seconds
        self._tools: list[dict[str, Any]] | None = None
        self._tools_fetched_at = 0.0

    async def aclose(self) -> None:
        await self._http.aclose()

    def _headers(self) -> dict[str, str]:
        headers = {
            "Content-Type": "application/json",
            "Accept": "application/json, text/event-stream",
        }
        if self._session_id:
            headers[SESSION_HEADER] = self._session_id
        if self._negotiated:
            headers["MCP-Protocol-Version"] = self._protocol_version
        return headers

    async def _send(
        self, payload: dict[str, Any]
    ) -> tuple[int, httpx.Headers, dict[str, Any] | None, str | None]:
        """POST one message. Returns (status, headers, response message, session id sent).

        An SSE reply is read event by event and the stream is closed at the matching
        response, so a server that keeps the stream open cannot hold the result back.
        """
        request_id = payload.get("id")
        headers = self._headers()
        sent_session = headers.get(SESSION_HEADER)
        try:
            async with self._http.stream("POST", self._url, json=payload, headers=headers) as response:
                if response.status_code >= 400 or request_id is None:
                    return response.status_code, response.headers, None, sent_session
                if "text/event-stream" in response.headers.get("content-type", ""):
                    message = await _read_sse(response, request_id)
                else:
                    message = json.loads(await response.aread())
                return response.status_code, response.headers, message, sent_session
        except httpx.TimeoutException as exc:
            raise McpTimeoutError("MCP server timed out") from exc
        except httpx.HTTPError as exc:
            raise McpTransportError(f"MCP server unreachable: {exc}") from exc
        except json.JSONDecodeError as exc:
            raise McpTransportError("MCP server returned a non-JSON response") from exc

    async def _rpc(self, method: str, params: dict[str, Any] | None = None) -> dict[str, Any]:
        payload: dict[str, Any] = {"jsonrpc": "2.0", "id": next(self._ids), "method": method}
        if params is not None:
            payload["params"] = params
        status, headers, message, sent_session = await self._send(payload)

        if status == 404 and sent_session:
            # Only drop the session this request used: a newer one may already be in place.
            if self._session_id == sent_session:
                self._initialized = False
                self._negotiated = False
                self._session_id = None
            raise McpSessionExpiredError("MCP session expired")
        if status >= 400:
            raise McpTransportError(f"MCP server returned HTTP {status}")

        if SESSION_HEADER in headers:
            self._session_id = headers[SESSION_HEADER]

        if not isinstance(message, dict):
            raise McpTransportError("MCP server returned an unexpected response")
        if message.get("error"):
            error = message["error"]
            raise McpRpcError(error.get("code", 0), error.get("message", "MCP error"), error.get("data"))
        return message.get("result") or {}

    async def _ensure_initialized(self) -> None:
        if self._initialized:
            return
        async with self._init_lock:
            if self._initialized:
                return
            self._negotiated = False
            self._session_id = None
            try:
                result = await self._rpc(
                    "initialize",
                    {
                        "protocolVersion": PROTOCOL_VERSION,
                        "capabilities": {},
                        "clientInfo": CLIENT_INFO,
                    },
                )
                self._protocol_version = result.get("protocolVersion", PROTOCOL_VERSION)
                self._negotiated = True
                status, *_ = await self._send({"jsonrpc": "2.0", "method": "notifications/initialized"})
                if status >= 400:
                    raise McpTransportError(f"MCP server rejected the handshake (HTTP {status})")
            except McpError:
                self._negotiated = False
                self._session_id = None
                raise
            self.server_info = result.get("serverInfo", {})
            self.instructions = result.get("instructions")
            # Set last, so no request skips the lock before the handshake is complete.
            self._initialized = True

    async def request(self, method: str, params: dict[str, Any] | None = None) -> dict[str, Any]:
        await self._ensure_initialized()
        try:
            return await self._rpc(method, params)
        except McpSessionExpiredError:
            await self._ensure_initialized()
            return await self._rpc(method, params)

    async def initialize(self) -> dict[str, Any]:
        await self._ensure_initialized()
        return self.server_info

    async def ping(self) -> dict[str, Any]:
        """Round-trip to the server, so an outage after start-up is detected."""
        await self.request("ping")
        return self.server_info

    async def list_tools(self, *, refresh: bool = False, allow_stale: bool = True) -> list[dict[str, Any]]:
        fresh = time.monotonic() - self._tools_fetched_at < self._tools_cache_seconds
        if self._tools is not None and fresh and not refresh:
            return self._tools
        async with self._tools_lock:
            fresh = time.monotonic() - self._tools_fetched_at < self._tools_cache_seconds
            if self._tools is not None and fresh and not refresh:
                return self._tools
            tools: list[dict[str, Any]] = []
            cursor: str | None = None
            try:
                while True:
                    result = await self.request("tools/list", {"cursor": cursor} if cursor else {})
                    tools.extend(result.get("tools", []))
                    cursor = result.get("nextCursor")
                    if not cursor:
                        break
            except McpError:
                # Metadata routes keep the last known list; callers about to run a tool fail fast.
                if self._tools is not None and allow_stale and not refresh:
                    return self._tools
                raise
            self._tools = tools
            self._tools_fetched_at = time.monotonic()
            return tools

    async def call_tool(self, name: str, arguments: dict[str, Any]) -> Any:
        result = await self.request("tools/call", {"name": name, "arguments": arguments})
        data = _decode_content(result)
        if result.get("isError"):
            raise McpToolError(data if isinstance(data, str) else json.dumps(data))
        return data
