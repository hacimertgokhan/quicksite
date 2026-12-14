# /// script
# dependencies = ["mcp>=1.12,<2", "httpx"]
# ///
"""Run against a local Quicksite server with uv run tests/smoke.py."""
import asyncio
import json
import os
from uuid import uuid4

import httpx
from mcp import ClientSession
from mcp.client.streamable_http import streamablehttp_client

url = "http://localhost:" + os.getenv("PORT", "8787")
admin = {"Authorization": "Bearer " + os.environ["QUICKSITE_TOKEN"]}
token = {"Authorization": "Bearer " + os.environ["MCP_TOKEN"]}


async def main():
    slug = "test-" + uuid4().hex[:10]
    domain = slug + ".example.org"
    host = slug + "." + domain
    args = {"subdomain": slug, "domain": domain, "html": "<h1>Ready</h1>"}
    async with httpx.AsyncClient(base_url=url, trust_env=False) as client:
        async def api(tool, data):
            res = await client.post("/api/" + tool, headers=admin, json=data)
            res.raise_for_status()
            return res.json()

        headers = (await client.get("/")).headers
        assert "frame-ancestors 'none'" in headers["content-security-policy"]
        assert headers["x-content-type-options"] == "nosniff"
        assert (await client.post("/api/list_sites", json={})).status_code == 401
        assert (await client.post("/mcp", headers=admin, json={})).status_code == 401
        assert (await client.post("/api/list_sites",headers=admin,content="{}")).status_code == 415
        assert (await client.post("/api/list_sites",headers=admin,json={"x":"a"*65536})).status_code == 413
        assert (await client.post("/api/add_domain", headers=token, json=args)).status_code == 401
        assert (await client.post("/mcp", headers={**token, "Origin": "https://invalid.example"}, json={})).status_code == 403
        assert (await client.get("/_cert?domain="+host)).status_code == 404
        await api("add_domain", {"domain": domain})
        try:
            async with streamablehttp_client(url + "/mcp", headers=token) as (read, write, _):
                async with ClientSession(read, write) as session:
                    await session.initialize()
                    tools = await session.list_tools()
                    assert len(tools.tools) == 5
                    async def call(name, payload):
                        reply = await session.call_tool(name, payload)
                        assert not reply.isError, reply.content
                        return json.loads(reply.content[0].text)

                    assert domain in await call("list_domains", {})
                    first = await call("publish_site", args)
                    assert first["host"] == host and first["url"] == url.replace("localhost",host+".localhost")
                    assert (await client.get("/_cert?domain="+host)).status_code == 200
                    async def read_host(path):
                        return await client.get(path, headers={"Host":host})
                    assert (await read_host("/")).text == args["html"]
                    assert (await read_host("/mcp")).status_code == 404
                    assert (await session.call_tool("publish_site", args)).isError
                    second = await call("publish_site", {"domain":domain, "subdomain":slug,"framework":"Next.js","version":first["version"],"files":{"index.html":"new","about/index.html":"nested","logo.png":{"base64":"YWJj"}}})
                    assert (await read_host("/about")).text == "nested"
                    assert (await read_host("/logo.png")).content == b"abc"
                    assert (await read_host("/")).text == "new"
                    assert len(await call("history", {"host":host})) == 2
                    assert second["version"] > first["version"]
                    await call("activate",{"host":host,"version":first["version"]})
                    assert (await read_host("/")).text == args["html"]
                    assert (await api("check_dns",{"domain":domain}))["status"]=="local-only"
                    assert (await api("check_dns",{"domain":"localhost"}))["status"]=="local"
                    moved = await api("move_site",{"host":host,"domain":"localhost","subdomain":slug,"version":first["version"]})
                    assert (await read_host("/")).status_code==404
                    host=moved["host"]
                    assert (await read_host("/")).text==args["html"]
                    assert len(await call("history",{"host":host}))==2
                    assert "traffic" not in {t.name for t in tools.tools}
                    traffic=await api("traffic",{"host":host})
                    assert sum(r["views"] for r in traffic)==5, traffic
                    assert sum(r["requests"] for r in traffic)==7
                    assert sum(r["missing"] for r in traffic)==1
                    print("Domain moves and daily traffic counters passed")
                    print("MCP initialize, discovery, publishing, isolation and rollback passed")
        finally:
            for site in await api("list_sites", {}):
                if site["host"] == host:
                    await api("delete_site",site)
            await api("remove_domain",{"domain":domain})


asyncio.run(main())
