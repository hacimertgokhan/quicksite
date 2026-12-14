# /// script
# dependencies = ["mcp>=1.12,<2"]
# ///
"""Publish the included example once through a Streamable HTTP MCP client."""
import asyncio
import os
from pathlib import Path

from mcp import ClientSession
from mcp.client.streamable_http import streamablehttp_client


async def publish():
    endpoint = os.getenv("MCP_URL", "http://localhost:" + os.getenv("PORT", "8787") + "/mcp")
    headers = {"Authorization": "Bearer " + os.environ["MCP_TOKEN"]}
    async with streamablehttp_client(endpoint, headers=headers) as (read, write, _):
        async with ClientSession(read, write) as session:
            await session.initialize()
            result = await session.call_tool(
                "publish_site",
                {
                    "domain": os.getenv("SITE_DOMAIN", "localhost"),
                    "subdomain": "hello",
                    "html": (Path(__file__).parent / "hello/index.html").read_text(),
                },
            )
            if result.isError:
                raise SystemExit(result.content[0].text)
            print(result.content[0].text)


asyncio.run(publish())
