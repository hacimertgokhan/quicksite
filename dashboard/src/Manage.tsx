import { useState, useEffect } from "react";
import {
  ArrowUpRight,
  Copy,
  Plus,
  RefreshCw,
  Trash2,
  Globe2,
  MoveRight,
} from "lucide-react";
import { toast } from "sonner";
import { api, address, type Site } from "./api";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
type DNS = { status: string; expected?: string[]; actual?: string[] };
const messages: Record<string, string> = {
  local: "Local routing is ready. Open any published site in this browser.",
  "local-only":
    "The console is running locally. Set up a public server before pointing DNS here.",
  pending:
    "No wildcard answer yet. Check the record with your provider and retry.",
  matched:
    "A random subdomain resolves to the same IP addresses as the console. Open a published site to verify HTTPS.",
  "console-unresolved": "Check the DNS record for the console first.",
  different:
    "The addresses differ. Verify the target or check your CDN settings.",
};
export function DomainPanel({
  domain,
  role,
  sites,
  create,
  remove,
  move,
}: {
  domain: string;
  role: string;
  sites: Site[];
  create: () => void;
  remove: () => void;
  move: (s: Site) => void;
}) {
  const local = domain === "localhost",
    offline = location.hostname === "localhost";
  const [dns, setDNS] = useState<DNS | undefined>(
    local
      ? { status: "local" }
      : offline
        ? { status: "local-only" }
        : undefined,
  );
  const [busy, setBusy] = useState(false);
  async function check() {
    setBusy(true);
    try {
      setDNS(await api<DNS>("check_dns", { domain }));
    } catch (e) {
      toast.error(String(e));
    } finally {
      setBusy(false);
    }
  }
  const target = offline
    ? "Your server's public IPv4 address"
    : location.hostname;
  return (
    <article className="rows">
      <div className="row flex-wrap">
        <span className="symbol">
          <Globe2 />
        </span>
        <div className="grow min-w-0">
          <strong>{domain}</strong>
          <small>
            {sites.length} {sites.length === 1 ? "site" : "sites"} ·{" "}
            {local ? "Local development" : "Wildcard routing"}
          </small>
        </div>
        {role !== "Viewer" && (
          <Button size="sm" onClick={create}>
            <Plus data-icon="inline-start" />
            New site
          </Button>
        )}
        {role === "Owner" && !local && (
          <Button
            variant="ghost"
            size="icon"
            aria-label={"Remove " + domain}
            onClick={remove}
            disabled={!!sites.length}
          >
            <Trash2 />
          </Button>
        )}
      </div>
      <div className="dns-body">
        {!local && (
          <div className="dns-line">
            <Badge variant="outline">{offline ? "A" : "CNAME"}</Badge>
            <code>*.{domain}</code>
            <MoveRight />
            <code>{target}</code>
            {!offline && (
              <Button
                variant="ghost"
                size="icon"
                aria-label="Copy DNS target"
                onClick={() =>
                  navigator.clipboard
                    .writeText(target)
                    .then(() => toast.success("Target copied"))
                    .catch(() => toast.error("Copy the target manually"))
                }
              >
                <Copy />
              </Button>
            )}
          </div>
        )}
        <div className="heading">
          <span role="status">
            {dns
              ? messages[dns.status]
              : "Add this wildcard at your DNS provider, then check it here."}
          </span>
          {!local && (
            <Button variant="outline" size="sm" disabled={busy} onClick={check}>
              <RefreshCw data-icon="inline-start" />
              {busy ? "Checking…" : "Check DNS"}
            </Button>
          )}
        </div>
        {dns?.actual?.length ? (
          <small>Wildcard answers · {dns.actual.join(", ")}</small>
        ) : null}
      </div>
      {sites.map((s) => (
        <div className="row" key={s.host}>
          <a
            className="link grow"
            target="_blank"
            rel="noreferrer"
            href={address(s.host)}
          >
            {s.host}
            <ArrowUpRight />
          </a>
          {role !== "Viewer" && (
            <Button size="sm" variant="outline" onClick={() => move(s)}>
              Edit address
            </Button>
          )}
        </div>
      ))}
    </article>
  );
}

type Counts = {
  requests: number;
  views: number;
  bytes: number;
  missing: number;
};
type Daily = Counts & { host: string; day: string };
const empty = (): Counts => ({ views: 0, requests: 0, bytes: 0, missing: 0 });
function add(a: Counts, b: Counts) {
  a.views += b.views;
  a.requests += b.requests;
  a.bytes += b.bytes;
  a.missing += b.missing;
}
function bytes(n: number) {
  return n < 1024
    ? n + " B"
    : n < 1048576
      ? (n / 1024).toFixed(1) + " KB"
      : (n / 1048576).toFixed(1) + " MB";
}
const date = (d: string) =>
  new Date(d + "T00:00:00Z").toLocaleDateString("en", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
export function Traffic({ sites }: { sites: Site[] }) {
  const [rows, setRows] = useState<Daily[]>([]),
    [host, setHost] = useState("all"),
    [days, period] = useState("7"),
    [selected, focus] = useState("");
  const [issue, setIssue] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    let active = true;
    async function load() {
      if (document.hidden) return;
      try {
        const result = await api<Daily[]>("traffic");
        if (active) {
          setRows(result);
          setNow(Date.now());
          setIssue(false);
        }
      } catch {
        if (active) setIssue(true);
      }
    }
    void load();
    const timer = setInterval(load, 10000);
    window.addEventListener("focus", load);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener("focus", load);
    };
  }, []);
  const byDay = new Map(
    Array.from(
      { length: Number(days) },
      (_, i) =>
        [
          new Date(now - (Number(days) - i - 1) * 86400000)
            .toISOString()
            .slice(0, 10),
          empty(),
        ] as const,
    ),
  );
  const bySite = new Map(
    sites
      .filter((s) => host === "all" || s.host === host)
      .map((s) => [s.host, empty()]),
  );
  const sum = empty();
  for (const r of rows) {
    const d = byDay.get(r.day),
      s = bySite.get(r.host);
    if (d && s) {
      add(d, r);
      add(s, r);
      add(sum, r);
    }
  }
  const max = Math.max(1, ...Array.from(byDay.values(), (d) => d.views));
  const current = byDay.has(selected) ? selected : [...byDay.keys()].pop()!;
  const stats = byDay.get(current)!;
  return (
    <section>
      <div className="heading">
        <h1>Traffic</h1>
        <div className="flex flex-wrap gap-2 min-w-0">
          <Select value={host} onValueChange={setHost}>
            <SelectTrigger aria-label="Site" className="max-w-52">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All sites</SelectItem>
              {sites.map((s) => (
                <SelectItem key={s.host} value={s.host}>
                  {s.host}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={days} onValueChange={period}>
            <SelectTrigger aria-label="Date range">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {["7", "30"].map((n) => (
                <SelectItem key={n} value={n}>
                  Last {n} days
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      <p>
        {issue
          ? "Could not refresh traffic. Retrying…"
          : "Daily totals in UTC, refreshed every 10 seconds. No tracking scripts or cookies."}
      </p>
      <div className="rows">
        <div className="metrics">
          {[
            ["Page views", sum.views],
            ["Requests", sum.requests],
            ["Data served", bytes(sum.bytes)],
            ["404 responses", sum.missing],
          ].map(([label, n]) => (
            <div key={label}>
              <small>{label}</small>
              <b>{n.toLocaleString("en")}</b>
            </div>
          ))}
        </div>
        <div className="chart">
          <div className="heading">
            <h2>Page views</h2>
            <span>
              {date(current)} · {stats.views} views · {stats.requests} requests
            </span>
          </div>
          <div className="series">
            {Array.from(byDay, ([d, row]) => (
              <button
                key={d}
                aria-label={date(d) + ", " + row.views + " views"}
                aria-pressed={d === current}
                onClick={() => focus(d)}
                onMouseEnter={() => focus(d)}
                onFocus={() => focus(d)}
              >
                <i
                  style={{ height: Math.max(1, (100 * row.views) / max) + "%" }}
                />
              </button>
            ))}
          </div>
          <div className="heading">
            <small>{date([...byDay.keys()][0])}</small>
            <small>Today</small>
          </div>
        </div>
      </div>
      <div className="rows">
        {bySite.size === 0 ? (
          <div className="row">Publish a site to start collecting traffic.</div>
        ) : (
          Array.from(bySite)
            .sort((a, b) => b[1].views - a[1].views)
            .map(([h, s]) => (
              <div key={h} className="row flex-wrap">
                <strong className="grow">{h}</strong>
                <span>
                  {s.views} views · {s.requests} requests · {bytes(s.bytes)}
                </span>
              </div>
            ))
        )}
      </div>
      <p>
        Views count successful HTML requests, including bots and reloads. Data
        served is measured before compression.
      </p>
    </section>
  );
}
