import { image } from "gpui-kit";

// File and folder icons (a copy of studio-git/fileicons.js; the SVGs live in mods/studio-git/icons): each language's own logo and
// folders marked by what they hold, from Material Icon Theme 5.40.0 (MIT,
// icons/LICENSE-material-icon-theme.txt), drawn in full color with image().

const icon = (name) => image(`mods/studio-git/icons/${name}.svg`).size(16).flex_none();

const BY_EXT = {
  ts: "typescript", mts: "typescript", cts: "typescript", tsx: "react_ts",
  js: "javascript", mjs: "javascript", cjs: "javascript", jsx: "react",
  json: "json", jsonc: "json", json5: "json",
  md: "markdown", mdx: "markdown", html: "html", htm: "html", xml: "xml",
  css: "css", scss: "sass", sass: "sass", less: "less",
  py: "python", pyi: "python", rs: "rust", go: "go", kt: "kotlin", kts: "kotlin", java: "java",
  swift: "swift", dart: "dart", c: "c", h: "h", cpp: "cpp", cc: "cpp", cxx: "cpp", hpp: "hpp", hh: "hpp",
  cs: "csharp", rb: "ruby", php: "php", vue: "vue", svelte: "svelte", astro: "astro", prisma: "prisma",
  sh: "console", bash: "console", zsh: "console", fish: "console",
  yml: "yaml", yaml: "yaml", toml: "toml", ini: "settings", cfg: "settings", conf: "settings", properties: "settings",
  lua: "lua", zig: "zig", ex: "elixir", exs: "elixir", nix: "nix", tf: "terraform", gradle: "gradle",
  graphql: "graphql", gql: "graphql", proto: "proto", pdf: "pdf",
  png: "image", jpg: "image", jpeg: "image", gif: "image", webp: "image", ico: "image", bmp: "image", svg: "svg",
  sql: "database", db: "database", sqlite: "database",
  zip: "zip", tar: "zip", gz: "zip", tgz: "zip", "7z": "zip", rar: "zip",
  lock: "lock", lockb: "lock", txt: "document", log: "log",
};

function byName(lower) {
  if (lower === "dockerfile" || lower.startsWith("dockerfile.") || /^(docker-)?compose([.-].*)?\.ya?ml$/.test(lower)) return "docker";
  if (lower === "makefile" || lower === "gnumakefile") return "makefile";
  if (lower === ".gitignore" || lower === ".gitattributes" || lower === ".gitmodules" || lower === ".gitkeep") return "git";
  if (lower === "package.json") return "nodejs";
  if (lower === "package-lock.json" || lower === "yarn.lock" || lower === "pnpm-lock.yaml" || lower === "bun.lockb" || lower === "cargo.lock") return "lock";
  if (/^tsconfig.*\.json$/.test(lower)) return "tsconfig";
  if (/^readme(\..*)?$/.test(lower)) return "readme";
  if (/^licen[cs]e(\..*)?$/.test(lower)) return "certificate";
  if (lower.startsWith(".env")) return "tune";
  if (lower === ".editorconfig") return "editorconfig";
  if (/^jest\.config\./.test(lower)) return "jest";
  if (/^vite\.config\./.test(lower)) return "vite";
  if (/^tailwind\.config\./.test(lower)) return "tailwindcss";
  if (lower === ".npmrc") return "npm";
  return null;
}

export function fileIcon(name) {
  const lower = name.toLowerCase();
  const ext = lower.includes(".") ? lower.split(".").pop() : "";
  return icon(byName(lower) ?? BY_EXT[ext] ?? "file");
}

const FOLDERS = {
  src: "folder-src", source: "folder-src", sources: "folder-src", crates: "folder-src", packages: "folder-src",
  lib: "folder-lib", libs: "folder-lib", pkg: "folder-lib", vendor: "folder-lib",
  app: "folder-app", apps: "folder-app",
  test: "folder-test", tests: "folder-test", __tests__: "folder-test", spec: "folder-test", specs: "folder-test", e2e: "folder-test",
  node_modules: "folder-node", dist: "folder-dist", build: "folder-dist", out: "folder-dist", ".next": "folder-dist",
  target: "folder-target", coverage: "folder-coverage",
  ".git": "folder-git", ".github": "folder-github", docs: "folder-docs", doc: "folder-docs",
  scripts: "folder-scripts", bin: "folder-scripts", public: "folder-public", static: "folder-public",
  images: "folder-images", img: "folder-images", icons: "folder-images",
  assets: "folder-resource", resources: "folder-resource", res: "folder-resource", media: "folder-resource",
  config: "folder-config", configs: "folder-config", ".config": "folder-config",
  components: "folder-components", tools: "folder-tools", ".vscode": "folder-vscode",
  migrations: "folder-database", db: "folder-database", database: "folder-database",
  utils: "folder-utils", helpers: "folder-utils", api: "folder-api", include: "folder-include",
  routes: "folder-routes", hooks: "folder-hook", tmp: "folder-temp", temp: "folder-temp",
  logs: "folder-log", log: "folder-log", env: "folder-environment", private: "folder-private", secrets: "folder-private",
};

export function folderIcon(name, open) {
  const base = FOLDERS[name.toLowerCase()] ?? "folder";
  return icon(open ? `${base}-open` : base);
}
