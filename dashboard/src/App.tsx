import { useState, useEffect, type FormEvent } from "react";
import {
  ArrowUpRight,
  ArrowRight,
  Box,
  Check,
  ChevronRight,
  CodeXml,
  Copy,
  FileLock2,
  FolderUp,
  Globe2,
  History,
  Layers3,
  LogOut,
  Plus,
  Search,
  Trash2,
  Waypoints,
  RefreshCw,
  Terminal,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Field,
  FieldGroup,
  FieldLabel,
  FieldDescription,
} from "@/components/ui/field";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogHeader,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import {
  Empty,
  EmptyTitle,
  EmptyDescription,
  EmptyHeader,
} from "@/components/ui/empty";
import { Toaster } from "@/components/ui/sonner";
import { toast } from "sonner";
import { Orbit } from "./art";
import { address, api, bundle, policy, type Site } from "./api";
import "./App.css";

const nav = [
  ["Sites", Layers3],
  ["Domains", Globe2],
  ["MCP", Waypoints],
] as const;
const starters = [
  ["HTML", "Paste a complete page", CodeXml],
  ["Privacy policy", "Format your policy text", FileLock2],
  ["Build folder", "Upload a static export", FolderUp],
] as const;
const formats = ["HTML", "Next.js", "Astro", "React", "Vue", "Vite"];
const endpoint = location.origin + "/mcp";
const config = JSON.stringify(
  {
    mcpServers: {
      quicksite: {
        type: "http",
        url: endpoint,
        headers: { Authorization: "Bearer <MCP_TOKEN>" },
      },
    },
  },
  null,
  2,
);
const brand = (
  <span className="brand">
    <img src="/mark.svg" width="29" height="29" alt="" />
    Quicksite
  </span>
);
function report(error: unknown) {
  toast.error(error instanceof Error ? error.message : "Request failed");
}
function choose(
  label: string,
  options: string[],
  selected: string,
  set: (v: string) => void,
) {
  return (
    <Field>
      <FieldLabel>{label}</FieldLabel>
      <Select value={selected} onValueChange={set}>
        <SelectTrigger aria-label={label} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((v) => (
            <SelectItem value={v} key={v}>
              {v}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}
function copy(value: string) {
  navigator.clipboard
    .writeText(value)
    .then(() => toast.success("Copied"))
    .catch(report);
}
function App() {
  const [signed, setSigned] = useState(!!sessionStorage.getItem("quicksite"));
  const [page, setPage] = useState(0),
    [busy, setBusy] = useState(false);
  const [sites, setSites] = useState<Site[]>([]),
    [domains, setDomains] = useState<string[]>([]);
  const [search, setSearch] = useState(""),
    [modal, show] = useState("");
  const [site, select] = useState<Site>(),
    [history, versions] = useState<Site[]>([]);
  const [domain, setDomain] = useState(""),
    [slug, setSlug] = useState(""),
    [framework, setFramework] = useState("HTML");
  const [method, setMethod] = useState("HTML"),
    [files, setFiles] = useState<File[]>([]);
  function signOut() {
    sessionStorage.removeItem("quicksite");
    setSigned(false);
    setSites([]);
    setDomains([]);
    show("");
    setPage(0);
  }
  async function refresh() {
    const [s, d] = await Promise.all([
      api<Site[]>("list_sites"),
      api<string[]>("list_domains"),
    ]);
    setSites(s);
    setDomains(d);
  }
  useEffect(() => {
    if (!signed) return;
    let disposed = false;
    let pending = false;
    async function sync() {
      if (pending || document.hidden) return;
      pending = true;
      try {
        const [published, roots] = await Promise.all([
          api<Site[]>("list_sites"),
          api<string[]>("list_domains"),
        ]);
        if (!disposed) {
          setSites(published);
          setDomains(roots);
        }
      } catch (error) {
        if (!disposed) {
          report(error);
          if (
            error instanceof Error &&
            error.message === "Invalid access token"
          )
            signOut();
        }
      } finally {
        pending = false;
      }
    }
    void sync();
    window.addEventListener("focus", sync);
    const timer = window.setInterval(sync, 10000);
    return () => {
      disposed = true;
      window.removeEventListener("focus", sync);
      window.clearInterval(timer);
    };
  }, [signed]);
  function editor(type = "HTML", current?: Site) {
    if (!domains.length) {
      setDomain("");
      show("Connect domain");
      return;
    }
    select(current);
    setFiles([]);
    setMethod(type);
    setFramework(current?.framework || "HTML");
    setDomain(
      current ? current.host.slice(current.host.indexOf(".") + 1) : domains[0],
    );
    setSlug(current?.host.split(".")[0] || "");
    show(current ? "Replace site" : "New site");
  }
  async function detail(current: Site) {
    try {
      versions(await api<Site[]>("history", { host: current.host }));
      select(current);
      show("Releases");
    } catch (e) {
      report(e);
    }
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const data = new FormData(e.currentTarget);
    const field = (k: string) => String(data.get(k) || "").trim();
    setBusy(true);
    try {
      if (!signed) {
        const key = field("key");
        await api("list_domains", {}, key);
        sessionStorage.setItem("quicksite", key);
        setSigned(true);
        return;
      }
      if (modal === "Connect domain") {
        await api("add_domain", { domain });
        setPage(1);
        toast.success("Domain added. Check your DNS records.");
      }
      if (modal === "Remove domain") await api("remove_domain", { domain });
      if (modal === "Delete site")
        await api("delete_site", { host: site?.host, version: site?.version });
      if (modal === "New site" || modal === "Replace site") {
        const folder = method === "Build folder";
        const content = folder
          ? { files: await bundle(files) }
          : {
              html:
                method === "HTML"
                  ? field("html")
                  : policy(field("app"), field("policy")),
            };
        await api("publish_site", {
          domain,
          subdomain: slug,
          version: site?.version,
          framework: folder ? framework : "HTML",
          spa: folder && data.has("spa"),
          ...content,
        });
        setFiles([]);
        setSearch("");
        setPage(0);
        toast.success("Published " + slug + "." + domain);
      }
      show("");
      await refresh();
    } catch (e) {
      report(e);
    } finally {
      setBusy(false);
    }
  }
  const filtered = sites.filter((s) => s.host.includes(search.toLowerCase()));
  const creating = modal === "New site" || modal === "Replace site";
  const newSite = (
    <Button onClick={() => editor()}>
      <Plus data-icon="inline-start" />
      New site
    </Button>
  );
  const addDomain = (
    <Button
      onClick={() => {
        setDomain("");
        show("Connect domain");
      }}
    >
      <Plus data-icon="inline-start" />
      Connect domain
    </Button>
  );
  return (
    <>
      <Toaster theme="dark" position="bottom-right" />
      {!signed ? (
        <main className="gate">
          <div className="gate-art">
            <Orbit />
          </div>
          <form onSubmit={submit}>
            {brand}
            <h1>Sign in to your workspace</h1>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="key">Access token</FieldLabel>
                <Input
                  id="key"
                  name="key"
                  type="password"
                  autoComplete="current-password"
                  required
                  placeholder="Enter your admin token"
                />
                <FieldDescription>
                  Use QUICKSITE_TOKEN from your server’s .env file.
                </FieldDescription>
              </Field>
              <Button disabled={busy}>
                Continue <ArrowRight data-icon="inline-end" />
              </Button>
            </FieldGroup>
          </form>
        </main>
      ) : (
        <>
          <header>
            <div className="wrap bar">
              {brand}
              <nav>
                {nav.map(([title, Icon], i) => (
                  <button
                    key={title}
                    aria-current={i === page ? "page" : undefined}
                    onClick={() => setPage(i)}
                  >
                    <Icon />
                    {title}
                  </button>
                ))}
              </nav>
              <div className="end">
                <span className="host">{location.host}</span>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Sign out"
                  title="Sign out"
                  onClick={signOut}
                >
                  <LogOut />
                </Button>
              </div>
            </div>
          </header>
          <main className="wrap content">
            {page === 0 && (
              <>
                <section className="hero">
                  <Orbit />
                  <div>
                    <h1>
                      {sites.length ? "Your sites" : "Publish your first site"}
                    </h1>
                    <p>
                      {sites.length
                        ? `${sites.length} published · ${domains.length} configured domain${domains.length === 1 ? "" : "s"}`
                        : "Start with a page, a build folder, or your AI assistant."}
                    </p>
                    <div className="flex gap-2 flex-wrap">
                      {domains.length ? newSite : addDomain}
                      <Button variant="outline" onClick={() => setPage(2)}>
                        <Waypoints data-icon="inline-start" />
                        Connect MCP
                      </Button>
                    </div>
                  </div>
                </section>
                {sites.length > 0 && (
                  <section>
                    <div className="heading">
                      <h2>Published sites</h2>
                      <div className="flex gap-2">
                        <div className="search">
                          <Search />
                          <Input
                            type="search"
                            placeholder="Find a site"
                            value={search}
                            aria-label="Find a site"
                            onChange={(e) => setSearch(e.target.value)}
                          />
                        </div>
                        <Button
                          variant="outline"
                          size="icon"
                          aria-label="Refresh"
                          onClick={() => refresh().catch(report)}
                        >
                          <RefreshCw />
                        </Button>
                      </div>
                    </div>
                    <div className="rows">
                      {filtered.map((s) => (
                        <div className="row" key={s.host}>
                          <span className="symbol">
                            <Globe2 />
                          </span>
                          <div className="grow min-w-0">
                            <a
                              className="link"
                              href={address(s.host)}
                              target="_blank"
                              rel="noreferrer"
                            >
                              {s.host}
                              <ArrowUpRight />
                            </a>
                            <small>
                              {s.files} {s.files === 1 ? "file" : "files"} ·{" "}
                              {Math.ceil(s.size / 1024)} KB ·{" "}
                              {new Date(s.created * 1000).toLocaleDateString(
                                "en",
                              )}
                            </small>
                          </div>
                          <Badge variant="outline">{s.framework}</Badge>
                          <Button variant="ghost" onClick={() => detail(s)}>
                            <History data-icon="inline-start" />v{s.version}
                          </Button>
                        </div>
                      ))}
                      {!filtered.length && (
                        <Empty>
                          <EmptyHeader>
                            <EmptyTitle>No matching sites</EmptyTitle>
                            <EmptyDescription>
                              Try another hostname.
                            </EmptyDescription>
                          </EmptyHeader>
                        </Empty>
                      )}
                    </div>
                  </section>
                )}
                <section>
                  <h2>Quick publish</h2>
                  <div className="starters">
                    {starters.map(([name, description, Icon]) => (
                      <button
                        className="starter"
                        key={name}
                        onClick={() => editor(name)}
                      >
                        <Icon />
                        <ChevronRight />
                        <strong>{name}</strong>
                        <small>{description}</small>
                      </button>
                    ))}
                  </div>
                </section>
              </>
            )}
            {page === 1 && (
              <section>
                <div className="heading">
                  <h1>Domains</h1>
                  {addDomain}
                </div>
                <p>
                  Point *.<span>your-domain.com</span> to this server with a
                  wildcard A or AAAA record. DNS is managed by your provider.
                </p>
                <div className="rows">
                  {domains.map((d) => (
                    <div key={d} className="row">
                      <span className="symbol">
                        <Globe2 />
                      </span>
                      <div className="grow min-w-0">
                        <strong>{d}</strong>
                        <small>
                          {d === "localhost" ? "Local development" : "*." + d} ·{" "}
                          {
                            sites.filter(
                              (s) =>
                                s.host.slice(s.host.indexOf(".") + 1) === d,
                            ).length
                          }{" "}
                          sites
                        </small>
                      </div>
                      {d !== "localhost" && (
                        <Button
                          variant="ghost"
                          aria-label={"Remove " + d}
                          size="icon"
                          onClick={() => {
                            setDomain(d);
                            show("Remove domain");
                          }}
                        >
                          <Trash2 />
                        </Button>
                      )}
                    </div>
                  ))}
                  {!domains.length && (
                    <Empty>
                      <EmptyHeader>
                        <EmptyTitle>No domains yet</EmptyTitle>
                        <EmptyDescription>
                          Connect a domain you control to start publishing.
                        </EmptyDescription>
                      </EmptyHeader>
                    </Empty>
                  )}
                </div>
              </section>
            )}
            {page === 2 && (
              <section>
                <h1>Connect MCP</h1>
                <p>
                  Give an AI client access to publishing and release history.
                </p>
                <div className="code">
                  <div className="heading">
                    <strong>
                      <Terminal /> Streamable HTTP
                    </strong>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => copy(config)}
                    >
                      <Copy data-icon="inline-start" />
                      Copy config
                    </Button>
                  </div>
                  <pre>{config}</pre>
                </div>
                <p>
                  Replace &lt;MCP_TOKEN&gt; with the agent token from your
                  server’s .env file. Keep it private. Anyone with this token
                  can replace content on all sites.
                </p>
                <h2>Try a prompt</h2>
                <div className="prompt">
                  List my configured domains. Publish a one-page site for my app
                  at support.{domains[0] || "example.com"} with a contact link
                  to my support address. Ask me for the address first.
                </div>
              </section>
            )}
            <footer>
              <Box />
              Quicksite <span>Self-hosted</span>
            </footer>
          </main>
        </>
      )}
      <Dialog
        open={!!modal}
        onOpenChange={(v) => {
          if (!v && !busy) show("");
        }}
      >
        <DialogContent className="max-h-[92dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{modal}</DialogTitle>
            <DialogDescription>
              {creating
                ? "Publish a complete static site. A replacement keeps up to five releases."
                : modal === "Connect domain"
                  ? "Enter a domain you control. Configure wildcard DNS separately."
                  : modal === "Remove domain"
                    ? "Remove " + domain + " from this workspace?"
                    : modal === "Delete site"
                      ? "Permanently delete " +
                        site?.host +
                        " and all its releases?"
                      : site?.host}
            </DialogDescription>
          </DialogHeader>
          {modal === "Releases" && site ? (
            <>
              <div>
                {history.map((r) => (
                  <div className="row" key={r.version}>
                    <div className="grow">
                      <strong>
                        v{r.version} · {r.framework}
                      </strong>
                      <small>
                        {new Date(r.created * 1000).toLocaleString("en")}
                      </small>
                    </div>
                    {r.active ? (
                      <Badge>
                        <Check /> Live
                      </Badge>
                    ) : (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={async () => {
                          try {
                            await api("activate", {
                              host: r.host,
                              version: r.version,
                            });
                            await refresh();
                            show("");
                            toast.success("Release restored");
                          } catch (e) {
                            report(e);
                          }
                        }}
                      >
                        Restore
                      </Button>
                    )}
                  </div>
                ))}
              </div>
              <DialogFooter>
                <Button variant="ghost" onClick={() => show("Delete site")}>
                  Delete site
                </Button>
                <Button
                  onClick={() =>
                    editor(
                      site.framework === "HTML" ? "HTML" : "Build folder",
                      site,
                    )
                  }
                >
                  Replace site
                </Button>
              </DialogFooter>
            </>
          ) : (
            <form onSubmit={submit}>
              <FieldGroup>
                {modal === "Connect domain" && (
                  <Field>
                    <FieldLabel htmlFor="domain">Root domain</FieldLabel>
                    <Input
                      id="domain"
                      value={domain}
                      required
                      placeholder="example.com"
                      onChange={(e) =>
                        setDomain(e.target.value.toLowerCase().trim())
                      }
                    />
                  </Field>
                )}
                {creating && (
                  <>
                    <div className="grid grid-cols-2 gap-3">
                      <Field>
                        <FieldLabel htmlFor="slug">Subdomain</FieldLabel>
                        <Input
                          id="slug"
                          required
                          maxLength={63}
                          placeholder="privacy"
                          disabled={!!site}
                          value={slug}
                          onChange={(e) =>
                            setSlug(e.target.value.toLowerCase())
                          }
                        />
                      </Field>
                      {choose(
                        "Domain",
                        site ? [domain] : domains,
                        domain,
                        setDomain,
                      )}
                    </div>
                    {choose(
                      "Source",
                      starters.map((s) => s[0]),
                      method,
                      setMethod,
                    )}
                    {method === "Privacy policy" && (
                      <Field>
                        <FieldLabel htmlFor="app">App name</FieldLabel>
                        <Input id="app" name="app" required />
                        <FieldLabel htmlFor="policy">
                          Your approved policy
                        </FieldLabel>
                        <Textarea
                          name="policy"
                          id="policy"
                          rows={7}
                          required
                          placeholder="Paste your policy, effective date and contact details."
                        />
                      </Field>
                    )}
                    {method === "HTML" && (
                      <Field>
                        <FieldLabel htmlFor="html">index.html</FieldLabel>
                        <Textarea
                          id="html"
                          name="html"
                          className="min-h-36"
                          placeholder="<h1>Hello, world!</h1>"
                          required
                        />
                      </Field>
                    )}
                    {method === "Build folder" && (
                      <>
                        {choose("Framework", formats, framework, setFramework)}
                        <Field>
                          <FieldLabel htmlFor="folder">
                            Output folder
                          </FieldLabel>
                          <Input
                            id="folder"
                            type="file"
                            {...{ webkitdirectory: "" }}
                            multiple
                            required
                            onChange={(e) =>
                              setFiles(Array.from(e.target.files || []))
                            }
                          />
                          <FieldDescription>
                            Choose out or dist with index.html at its root. All
                            files will be public.
                          </FieldDescription>
                          <FieldLabel>
                            <input
                              type="checkbox"
                              name="spa"
                              defaultChecked={site?.spa}
                            />{" "}
                            Route unmatched pages to index.html
                          </FieldLabel>
                        </Field>
                      </>
                    )}
                  </>
                )}
                <DialogFooter>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy}
                    onClick={() => show("")}
                  >
                    Cancel
                  </Button>
                  <Button
                    disabled={busy}
                    variant={
                      modal.startsWith("Delete") || modal.startsWith("Remove")
                        ? "destructive"
                        : "default"
                    }
                  >
                    {busy ? "Working…" : creating ? "Publish" : modal}
                  </Button>
                </DialogFooter>
              </FieldGroup>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
export default App;
