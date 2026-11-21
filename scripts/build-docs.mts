// Build the documentation site from the Markdown files in this repository.
//   npm run docs            writes ./site (not committed). Open site/index.html in a browser.
//   npx tsx scripts/build-docs.mts <folder>
// The pages and their order are in docs/site.json. A page listed there that does not exist yet is left out and named.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { marked } from "marked";

type Site = { title: string; tagline: string; sections: Array<{ name: string; pages: Array<[string, string]> }> };
export type Built = { pages: number; missing: string[]; out: string; files: string[] };
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const slugOf = (file: string) => file.replace(/\.md$/, "").replace(/^docs\//, "").replace(/README$/i, "index").replace(/[^A-Za-z0-9/_-]+/g, "-").toLowerCase() + ".html";

const CSS = `:root{--bg:#fff;--ink:#15181d;--muted:#566074;--line:#e3e6eb;--accent:#1f4fd8;--panel:#f6f7f9;--code:#eef1f6}
@media (prefers-color-scheme: dark){:root{--bg:#0f1115;--ink:#eef0f4;--muted:#98a2b3;--line:#2a2f38;--accent:#8fb0ff;--panel:#171a20;--code:#222730}}
*{box-sizing:border-box}body{margin:0;font:16px/1.6 system-ui,-apple-system,Segoe UI,sans-serif;color:var(--ink);background:var(--bg)}
a{color:var(--accent)}.skip{position:absolute;left:-9999px}.skip:focus{left:8px;top:8px;background:var(--bg);padding:8px;border:2px solid var(--accent)}
.wrap{display:grid;grid-template-columns:280px minmax(0,1fr);min-height:100vh}
nav{background:var(--panel);border-right:1px solid var(--line);padding:20px 16px;font-size:14px}nav h2{font-size:12px;text-transform:uppercase;letter-spacing:.05em;color:var(--muted);margin:18px 0 6px}
nav a{display:block;padding:3px 0;text-decoration:none}nav a[aria-current]{font-weight:700;text-decoration:underline}nav .home{font-size:18px;font-weight:700;color:var(--ink)}
main{padding:28px 36px 60px;max-width:860px}h1{font-size:30px;line-height:1.2}h2{margin-top:34px;border-bottom:1px solid var(--line);padding-bottom:4px}
code{background:var(--code);padding:1px 5px;border-radius:4px;font-size:.92em}pre{background:var(--code);padding:14px;border-radius:8px;overflow-x:auto}pre code{background:none;padding:0}
table{border-collapse:collapse;display:block;overflow-x:auto;max-width:100%}th,td{border:1px solid var(--line);padding:6px 10px;text-align:left;vertical-align:top}th{background:var(--panel)}
img{max-width:100%}.draft{background:var(--panel);border:1px solid var(--line);border-radius:8px;padding:8px 12px;color:var(--muted)}footer{margin-top:50px;color:var(--muted);font-size:13px}
@media (max-width:800px){.wrap{display:block}nav{border-right:0;border-bottom:1px solid var(--line)}main{padding:20px 16px 50px}}`;

export function buildDocs(outDir: string, root = process.cwd()): Built {
  const site = JSON.parse(readFileSync(path.join(root, "docs/site.json"), "utf8")) as Site;
  const listed = site.sections.flatMap((s) => s.pages.map(([file, title]) => ({ file, title, section: s.name })));
  const have = listed.filter((p) => existsSync(path.join(root, p.file))), missing = listed.filter((p) => !existsSync(path.join(root, p.file))).map((p) => p.file);
  const slug = new Map(have.map((p) => [p.file, slugOf(p.file)]));
  rmSync(outDir, { recursive: true, force: true }); mkdirSync(outDir, { recursive: true });
  const files: string[] = [];
  const write = (rel: string, content: string) => { const full = path.join(outDir, rel); mkdirSync(path.dirname(full), { recursive: true }); writeFileSync(full, content); files.push(rel); };
  const up = (rel: string) => "../".repeat(rel.split("/").length - 1);
  const navFor = (current: string) => `<nav aria-label="Pages"><a class="home" href="${up(current)}index.html">${esc(site.title)}</a>` + site.sections.map((s) => {
    const links = s.pages.filter(([f]) => slug.has(f)).map(([f, t]) => `<a href="${up(current)}${slug.get(f)}"${slug.get(f) === current ? ' aria-current="page"' : ""}>${esc(t)}</a>`).join("");
    return links ? `<h2>${esc(s.name)}</h2>${links}` : "";
  }).join("") + `</nav>`;
  const page = (rel: string, title: string, body: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)} · ${esc(site.title)}</title><link rel="stylesheet" href="${up(rel)}style.css"></head><body><a class="skip" href="#content">Skip to the content</a><div class="wrap">${navFor(rel)}<main id="content">${body}<footer>Built from the Markdown files in the repository. Every claim on these pages is meant to be checkable there.</footer></main></div></body></html>`;

  for (const p of have) {
    const rel = slug.get(p.file)!, dir = path.dirname(p.file);
    let html = marked.parse(readFileSync(path.join(root, p.file), "utf8"), { gfm: true, async: false }) as string;
    // Links to other pages of the site point at the built page. A link to a file that is not a page (a test, a script)
    // would lead nowhere on a website, so it becomes plain text.
    html = html.replace(/<a href="([^"#]+)(#[^"]*)?">([\s\S]*?)<\/a>/g, (whole, href: string, hash: string | undefined, text: string) => {
      if (/^(https?:|mailto:)/.test(href)) return whole;
      const target = path.posix.normalize(path.posix.join(dir === "." ? "" : dir, href));
      return slug.has(target) ? `<a href="${up(rel)}${slug.get(target)}${hash ?? ""}">${text}</a>` : text;
    });
    // Pictures are copied beside the page that shows them.
    html = html.replace(/<img src="([^"]+)"/g, (whole, src: string) => {
      if (/^https?:/.test(src)) return whole;
      const from = path.join(root, dir, src);
      if (!existsSync(from)) return whole;
      const to = path.posix.join("img", path.basename(src)); write(to, readFileSync(from) as unknown as string); return `<img src="${up(rel)}${to}"`;
    });
    write(rel, page(rel, p.title, (p.section.startsWith("Drafts") ? `<p class="draft">A draft. It has not been published anywhere.</p>` : "") + html));
  }
  const home = `<h1>${esc(site.title)}</h1><p>${esc(site.tagline)}</p>` + site.sections.map((s) => {
    const links = s.pages.filter(([f]) => slug.has(f)).map(([f, t]) => `<li><a href="${slug.get(f)}">${esc(t)}</a></li>`).join("");
    return links ? `<h2>${esc(s.name)}</h2><ul>${links}</ul>` : "";
  }).join("");
  write("index.html", page("index.html", "Documentation", home));
  write("style.css", CSS);
  return { pages: have.length, missing, out: outDir, files };
}

if (process.argv[1] && import.meta.url.endsWith(path.basename(process.argv[1]))) {
  const out = buildDocs(process.argv[2] ?? "site");
  console.log(`Built ${out.pages} pages into ${out.out}/. Open ${out.out}/index.html.`);
  for (const m of out.missing) console.log(`Listed in docs/site.json but not written yet: ${m}`);
}
