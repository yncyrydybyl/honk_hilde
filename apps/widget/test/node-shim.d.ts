// The widget has no @types/node; the tests only read two docs from disk.
declare module "node:fs" {
  export function readFileSync(path: URL | string, encoding: "utf8"): string;
}
