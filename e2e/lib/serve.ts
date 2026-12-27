/**
 * Zero-dependency static server for the built widget (Node >= 23 runs this .ts directly).
 *
 *   node e2e/lib/serve.ts --dir apps/widget/dist --port 4437 --csp            # http, local specs
 *   node e2e/lib/serve.ts --dir apps/widget/dist --port 8457 --https --csp    # https://localhost for Element
 *
 * With --csp it also sends the Content-Security-Policy from dist/index.html's meta tag as a header
 * (what a production server sends), so CSP regressions fail here first. A self-signed certificate
 * for --https is generated into e2e/.certs/ (gitignored).
 */
import { createServer as createHttp, type IncomingMessage, type ServerResponse } from "node:http";
import { createServer as createHttps } from "node:https";
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import { join, extname, normalize, resolve, dirname } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const E2E = resolve(HERE, "..");
export const DIST = resolve(E2E, "../apps/widget/dist");

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ico": "image/x-icon",
};

/** The CSP the build puts into index.html; `frame-ancestors` only works as a header. */
export function distCsp(dir = DIST): string {
  const html = readFileSync(join(dir, "index.html"), "utf8");
  const m = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/);
  if (!m) throw new Error("no CSP meta in dist/index.html: run npm run build -w @honkhilde/widget");
  const csp = m[1]!.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
  return `${csp}; frame-ancestors *`;
}

function ensureCert(): { key: Buffer; cert: Buffer } {
  const dir = join(E2E, ".certs");
  const key = join(dir, "key.pem"), cert = join(dir, "cert.pem");
  if (!existsSync(key) || !existsSync(cert)) {
    mkdirSync(dir, { recursive: true });
    execFileSync("openssl", [
      "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "825", "-keyout", key, "-out", cert,
      "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost,IP:127.0.0.1",
    ], { stdio: "ignore" });
  }
  return { key: readFileSync(key), cert: readFileSync(cert) };
}

export function startServer(o: { dir: string; port: number; https?: boolean; csp?: boolean }) {
  const root = resolve(o.dir);
  const csp = o.csp ? distCsp(root) : null;
  const handler = (req: IncomingMessage, res: ServerResponse) => {
    const path = decodeURIComponent((req.url ?? "/").split("?")[0]!.split("#")[0]!);
    if (path === "/healthz") { res.writeHead(200); res.end("ok\n"); return; }
    let rel = normalize(path).replace(/^(\.\.[/\\])+/, "");
    if (rel === "/" || rel === "") rel = "/index.html";
    const file = join(root, rel);
    if (!file.startsWith(root) || !existsSync(file) || !statSync(file).isFile()) { res.writeHead(404); res.end("404"); return; }
    const headers: Record<string, string> = {
      "content-type": TYPES[extname(file)] ?? "application/octet-stream",
      "cache-control": "no-cache",
    };
    if (csp && extname(file) === ".html") headers["content-security-policy"] = csp;
    res.writeHead(200, headers);
    res.end(readFileSync(file));
  };
  const server = o.https ? createHttps(ensureCert(), handler) : createHttp(handler);
  server.listen(o.port, "127.0.0.1");
  return server;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2);
  const get = (k: string, d?: string) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : d; };
  const port = Number(get("--port", "4437"));
  startServer({ dir: get("--dir", DIST)!, port, https: a.includes("--https"), csp: a.includes("--csp") });
  console.log(`[serve] ${a.includes("--https") ? "https" : "http"}://localhost:${port}/`);
}
