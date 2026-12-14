export type Site = {
  host: string;
  framework: string;
  version: number;
  files: number;
  created: number;
  size: number;
  spa: boolean;
  active: boolean;
};
export const address = (host: string) =>
  location.protocol +
  "//" +
  host +
  (location.hostname === "localhost" && !host.endsWith(".localhost")
    ? ".localhost"
    : "") +
  (location.port ? ":" + location.port : "");
export async function api<T>(name: string, data: unknown = {}, key?: string) {
  const r = await fetch("/api/" + name, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(key ? { Authorization: "Bearer " + key } : {}),
    },
    body: JSON.stringify(data),
  });
  const value = await r.json().catch(() => null);
  if (!r.ok) throw Error(value?.error || "Request failed (" + r.status + ")");
  return value as T;
}
export function policy(title: string, body: string) {
  const escape = (s: string) =>
    s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Privacy policy · ${escape(title)}</title><style>body{font:18px/1.7 system-ui;max-width:42rem;margin:9vh auto;padding:0 6vw;color:#202020}article{white-space:pre-wrap;overflow-wrap:anywhere}h1{font-size:clamp(2rem,6vw,3.7rem);letter-spacing:-.055em;line-height:1.1}header{border-bottom:1px solid #ddd;padding-bottom:1rem;font-weight:600}</style><header>${escape(title)}</header><h1>Privacy policy</h1><article>${escape(body)}</article></html>`;
}
export async function bundle(files: File[]) {
  if (
    !files.length ||
    files.length > 2000 ||
    files.reduce((n, f) => n + f.size, 0) > 32 * 1024 * 1024
  )
    throw Error(
      "Choose a folder with up to 2,000 files and 32 MiB of content.",
    );
  const out: Record<string, { base64: string }> = Object.create(null);
  for (const file of files) {
    const name = file.webkitRelativePath.split("/").slice(1).join("/");
    if (name.endsWith(".DS_Store")) continue;
    const base64 = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(",")[1]);
      reader.onerror = () => reject(Error("Cannot read " + name));
      reader.readAsDataURL(file);
    });
    out[name] = { base64 };
  }
  if (!out["index.html"])
    throw Error("Choose the build output folder containing index.html.");
  return out;
}
export const inviteCode = new URLSearchParams(location.hash.slice(1)).get(
  "invite",
);
if (inviteCode) window.history.replaceState(null, "", location.pathname);
sessionStorage.removeItem("quicksite");
