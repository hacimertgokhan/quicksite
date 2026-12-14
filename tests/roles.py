# /// script
# dependencies = ["httpx"]
# ///
"""Exercise the account lifecycle only in an isolated test database."""
import os
import secrets
import httpx

if os.getenv("QUICKSITE_TEST_INSTANCE") != "1":
    raise SystemExit("Requires a disposable workspace and QUICKSITE_TEST_INSTANCE=1")
root = "http://localhost:" + os.getenv("PORT", "8787")
auth = {"Authorization": "Bearer " + os.environ["QUICKSITE_TOKEN"]}
owner = httpx.Client(base_url=root, headers=auth, trust_env=False)
user = httpx.Client(base_url=root, headers={"Origin": root}, trust_env=False,timeout=20)
name="qa-"+secrets.token_hex(5)
password=secrets.token_urlsafe(32)

def call(client,action,**payload):
    r=client.post("/api/"+action,json=payload)
    assert r.status_code==200,(action,r.status_code)
    return r.json()

invitation=call(owner,"invite",username=name,role="Publisher")
profile=call(user,"login",**invitation,password=password)
uid=profile["id"]
assert user.post("/api/login",json={**invitation,"password":password}).status_code==401
assert user.post("/api/users",json={}).status_code==403
assert user.post("/api/add_domain",json={"domain":"a.test"}).status_code==403
assert user.post("/api/list_sites",headers={"Origin":"https://other.test"},json={}).status_code==403
assert next(iter(user.cookies.jar)).has_nonstandard_attr("HttpOnly")
outside=call(owner,"publish_site",domain="localhost",subdomain=name+"-private",html="private")
assert call(user,"list_sites")==[]
assert call(user,"history",host=outside["host"])==[]
assert user.post("/api/publish_site",json={"domain":"localhost","subdomain":name+"-private","html":"changed","version":outside["version"]}).status_code!=200
for tool in ("activate","delete_site","move_site"):
    assert user.post("/api/"+tool,json={**outside,"domain":"localhost","subdomain":name+"-other"}).status_code!=200
site=call(user,"publish_site",domain="localhost",subdomain=name,html="member")
assert len(call(user,"list_sites"))==1
key=call(user,"rotate_key")["token"]
def mcp():
    return user.post("/mcp",headers={"Authorization":"Bearer "+key},json={
        "jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"list_sites","arguments":{}}})
assert mcp().status_code==200 and outside["host"] not in mcp().text
call(owner,"set_role",id=uid,role="Viewer")
assert user.post("/api/me",json={}).status_code==401 and mcp().status_code==401
assert call(user,"login",username=name,password=password)["role"]=="Viewer"
assert len(call(user,"list_sites"))>=2
for tool in ("publish_site","delete_site","move_site","activate","rotate_key","users","invite"):
    assert user.post("/api/"+tool,json=site).status_code==403
call(owner,"disable",id=uid)
assert user.post("/api/me",json={}).status_code==401
assert user.post("/api/login",json={"username":name,"password":password}).status_code==401
for data in [outside,site]:
    call(owner,"delete_site",**data)
print("Single-use invites, cookie sessions, account isolation, viewer restrictions, MCP scope and revocation passed")
