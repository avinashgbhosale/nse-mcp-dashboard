import asyncio
import json

import httpx
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.mcp_client import McpClient

TOOLS = [
    {
        "name": "moving_average",
        "description": "SMA",
        "inputSchema": {
            "type": "object",
            "properties": {"symbol": {"type": "string"}, "days": {"type": "integer"}},
            "required": ["symbol", "days"],
            "additionalProperties": False,
        },
        "annotations": {"readOnlyHint": True},
    },
    {
        "name": "force_gc",
        "description": "GC",
        "inputSchema": {"type": "object", "properties": {}},
        "annotations": {"readOnlyHint": False},
    },
    {
        "name": "broken",
        "description": "always fails",
        "inputSchema": {"type": "object", "properties": {}},
        "annotations": {"readOnlyHint": True},
    },
    {
        "name": "plain",
        "description": "text result over SSE",
        "inputSchema": {"type": "object", "properties": {}},
        "annotations": {"readOnlyHint": True},
    },
]


class NeverEndingStream(httpx.AsyncByteStream):
    """Delivers one event, then behaves like a stream the server never closes."""

    def __init__(self, event: str):
        self.event = event

    async def __aiter__(self):
        yield self.event.encode()
        raise AssertionError("client kept reading after the matching event")


class FakeMcp:
    def __init__(self):
        self.calls = []
        self.down = False
        self.reject_notification = False
        self.open_stream = False
        self.sessions = 0
        self.expired = set()

    def __call__(self, request: httpx.Request) -> httpx.Response:
        if self.down:
            raise httpx.ConnectError("boom")
        msg = json.loads(request.content)
        self.calls.append(msg)
        method, rid = msg["method"], msg.get("id")
        if request.headers.get("mcp-session-id") in self.expired:
            return httpx.Response(404)
        if method == "initialize":
            self.sessions += 1
            body = {"jsonrpc": "2.0", "id": rid, "result": {"protocolVersion": "2025-03-26", "serverInfo": {"name": "fake"}}}
            return httpx.Response(200, json=body, headers={"mcp-session-id": f"s{self.sessions}"})
        elif method == "notifications/initialized":
            return httpx.Response(500 if self.reject_notification else 202)
        elif method == "ping":
            result = {}
        elif method == "tools/list":
            result = {"tools": TOOLS}
        elif method == "tools/call":
            name = msg["params"]["name"]
            if name == "broken":
                result = {"content": [{"type": "text", "text": "NullPointerException"}], "isError": True}
            elif name == "plain":
                body = {"jsonrpc": "2.0", "id": rid, "result": {"content": [{"type": "text", "text": "hello"}]}}
                event = f"event: message\ndata: {json.dumps(body)}\n\n"
                headers = {"content-type": "text/event-stream"}
                if self.open_stream:
                    return httpx.Response(200, headers=headers, stream=NeverEndingStream(event))
                return httpx.Response(200, headers=headers, text=event)
            else:
                text = json.dumps({"echo": msg["params"]["arguments"]})
                result = {"content": [{"type": "text", "text": text}], "isError": False}
        else:
            return httpx.Response(200, json={"jsonrpc": "2.0", "id": rid, "error": {"code": -32601, "message": "nope"}})
        return httpx.Response(200, json={"jsonrpc": "2.0", "id": rid, "result": result})


@pytest.fixture
def fake():
    return FakeMcp()


@pytest.fixture
def client(fake):
    app.state.mcp = McpClient("http://mcp.test/mcp", transport=httpx.MockTransport(fake))
    with TestClient(app) as c:
        yield c
    del app.state.mcp


def test_health_reports_upstream_server(client):
    body = client.get("/api/health").json()
    assert body["status"] == "ok"
    assert body["mcp_server"] == {"name": "fake"}


def test_tools_hide_mutating_tools(client):
    body = client.get("/api/tools").json()
    names = [t["name"] for t in body["tools"]]
    assert "moving_average" in names
    assert "force_gc" not in names
    assert body["count"] == len(names)


def test_tools_list_is_cached(client, fake):
    client.get("/api/tools")
    client.get("/api/tools")
    assert [c["method"] for c in fake.calls].count("tools/list") == 1
    assert [c["method"] for c in fake.calls].count("initialize") == 1


def test_get_tool(client):
    assert client.get("/api/tools/moving_average").json()["input_schema"]["required"] == ["symbol", "days"]
    assert client.get("/api/tools/nope").status_code == 404


def test_call_tool_returns_decoded_json(client, fake):
    r = client.post("/api/tools/moving_average", json={"symbol": "TCS", "days": 20})
    assert r.status_code == 200
    assert r.json() == {
        "tool": "moving_average",
        "arguments": {"symbol": "TCS", "days": 20},
        "data": {"echo": {"symbol": "TCS", "days": 20}},
    }
    assert fake.calls[-1]["params"] == {"name": "moving_average", "arguments": {"symbol": "TCS", "days": 20}}


def test_call_tool_rejects_bad_arguments_without_calling_upstream(client, fake):
    r = client.post("/api/tools/moving_average", json={"symbol": "TCS", "days": "x", "extra": 1})
    assert r.status_code == 422
    assert len(r.json()["detail"]["errors"]) == 2
    assert not [c for c in fake.calls if c["method"] == "tools/call"]


def test_mutating_tool_cannot_be_called(client, fake):
    assert client.post("/api/tools/force_gc", json={}).status_code == 404
    assert not [c for c in fake.calls if c["method"] == "tools/call"]


def test_tool_error_becomes_502(client):
    r = client.post("/api/tools/broken", json={})
    assert r.status_code == 502
    assert "NullPointerException" in r.json()["detail"]


def test_sse_and_plain_text_result(client):
    assert client.post("/api/tools/plain", json={}).json()["data"] == "hello"


def test_upstream_down_becomes_502(client, fake):
    fake.down = True
    assert client.get("/api/tools").status_code == 502


def test_health_detects_outage_after_startup(client, fake):
    assert client.get("/api/health").status_code == 200
    fake.down = True
    assert client.get("/api/health").status_code == 502


def test_stale_tool_list_is_served_during_outage(client, fake):
    client.get("/api/tools")
    client.app.state.mcp._tools_fetched_at = -1e9
    fake.down = True
    assert client.get("/api/tools").json()["count"] == 3


def test_tool_call_fails_fast_when_catalogue_refresh_fails(client, fake):
    client.get("/api/tools")
    client.app.state.mcp._tools_fetched_at = -1e9
    fake.down = True
    before = len(fake.calls)
    assert client.post("/api/tools/moving_average", json={"symbol": "TCS", "days": 20}).status_code == 502
    assert len(fake.calls) == before


def test_rejected_handshake_is_retried(client, fake):
    fake.reject_notification = True
    assert client.get("/api/health").status_code == 502
    fake.reject_notification = False
    assert client.get("/api/health").status_code == 200
    assert fake.sessions == 2


def test_sse_result_returned_while_stream_stays_open(client, fake):
    fake.open_stream = True
    assert client.post("/api/tools/plain", json={}).json()["data"] == "hello"


def test_expired_session_is_renewed(client, fake):
    client.get("/api/tools")
    fake.expired.add("s1")
    assert client.post("/api/tools/plain", json={}).json()["data"] == "hello"
    assert fake.sessions == 2


def test_late_404_for_old_session_keeps_the_new_one(fake):
    async def scenario():
        gate = asyncio.Event()

        async def handler(request: httpx.Request) -> httpx.Response:
            if json.loads(request.content)["method"] == "ping" and not gate.is_set():
                await gate.wait()
            return fake(request)

        mcp = McpClient("http://mcp.test/mcp", transport=httpx.MockTransport(handler))
        await mcp.initialize()
        fake.expired.add("s1")
        slow = asyncio.create_task(mcp.request("ping"))  # sent with s1, answered late
        await asyncio.sleep(0.01)
        assert await mcp.call_tool("plain", {}) == "hello"  # renews to s2
        gate.set()
        await slow
        assert mcp._session_id == "s2" and fake.sessions == 2
        await mcp.aclose()

    asyncio.run(scenario())
