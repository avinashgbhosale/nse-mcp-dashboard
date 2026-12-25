from __future__ import annotations

from contextlib import asynccontextmanager
from pathlib import Path
from typing import Annotated, Any

from fastapi import Body, Depends, FastAPI, HTTPException, Request
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from jsonschema import Draft202012Validator

from .config import settings
from .mcp_client import (
    McpClient,
    McpError,
    McpRpcError,
    McpTimeoutError,
    McpToolError,
)


@asynccontextmanager
async def lifespan(app: FastAPI):
    if not hasattr(app.state, "mcp"):
        app.state.mcp = McpClient(
            settings.mcp_url,
            timeout=settings.mcp_timeout_seconds,
            tools_cache_seconds=settings.tools_cache_seconds,
        )
    yield
    await app.state.mcp.aclose()


app = FastAPI(
    title="NSE Bhavcopy MCP API",
    description="REST facade over the NSE Bhavcopy MCP server.",
    version="0.1.0",
    lifespan=lifespan,
)


def get_mcp(request: Request) -> McpClient:
    return request.app.state.mcp


Mcp = Annotated[McpClient, Depends(get_mcp)]


def _is_exposed(tool: dict[str, Any]) -> bool:
    if settings.allow_mutating_tools:
        return True
    return bool(tool.get("annotations", {}).get("readOnlyHint"))


def _public(tool: dict[str, Any]) -> dict[str, Any]:
    return {
        "name": tool["name"],
        "description": tool.get("description", ""),
        "input_schema": tool.get("inputSchema", {"type": "object", "properties": {}}),
    }


def _upstream_error(exc: McpError) -> HTTPException:
    if isinstance(exc, McpTimeoutError):
        return HTTPException(504, "The NSE MCP server timed out")
    if isinstance(exc, McpToolError):
        return HTTPException(502, f"NSE tool failed: {exc}")
    if isinstance(exc, McpRpcError):
        return HTTPException(502, f"NSE MCP error {exc.code}: {exc.message}")
    return HTTPException(502, str(exc))


async def _exposed_tools(mcp: McpClient, *, allow_stale: bool = True) -> list[dict[str, Any]]:
    try:
        tools = await mcp.list_tools(allow_stale=allow_stale)
    except McpError as exc:
        raise _upstream_error(exc) from exc
    return [t for t in tools if _is_exposed(t)]


async def _find_tool(mcp: McpClient, name: str, *, allow_stale: bool = True) -> dict[str, Any]:
    for tool in await _exposed_tools(mcp, allow_stale=allow_stale):
        if tool["name"] == name:
            return tool
    raise HTTPException(404, f"Unknown tool: {name}")


@app.get("/api/health")
async def health(mcp: Mcp) -> dict[str, Any]:
    try:
        server = await mcp.ping()
    except McpError as exc:
        raise _upstream_error(exc) from exc
    return {"status": "ok", "mcp_url": settings.mcp_url, "mcp_server": server}


@app.get("/api/tools")
async def list_tools(mcp: Mcp) -> dict[str, Any]:
    tools = [_public(t) for t in await _exposed_tools(mcp)]
    return {"count": len(tools), "tools": tools}


@app.get("/api/tools/{name}")
async def get_tool(name: str, mcp: Mcp) -> dict[str, Any]:
    return _public(await _find_tool(mcp, name))


@app.post("/api/tools/{name}")
async def call_tool(
    name: str,
    mcp: Mcp,
    arguments: Annotated[dict[str, Any], Body()] = {},  # noqa: B006
) -> dict[str, Any]:
    """Call an NSE MCP tool. The request body is the tool's arguments object."""
    # No stale catalogue here: if the upstream is down the call would only time out a second time.
    tool = await _find_tool(mcp, name, allow_stale=False)
    validator = Draft202012Validator(tool.get("inputSchema", {}))
    errors = [
        {"field": "/".join(str(p) for p in e.path) or None, "message": e.message}
        for e in validator.iter_errors(arguments)
    ]
    if errors:
        raise HTTPException(422, detail={"message": "Invalid tool arguments", "errors": errors})
    try:
        data = await mcp.call_tool(name, arguments)
    except McpError as exc:
        raise _upstream_error(exc) from exc
    return {"tool": name, "arguments": arguments, "data": data}


_dist = Path(settings.frontend_dist)
if (_dist / "index.html").is_file():
    app.mount("/assets", StaticFiles(directory=_dist / "assets"), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    async def spa(path: str) -> FileResponse:
        if path.startswith("api/"):
            raise HTTPException(404, "Not found")
        return FileResponse(_dist / "index.html")
