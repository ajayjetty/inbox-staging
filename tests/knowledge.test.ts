import { afterAll, beforeAll, describe, expect, it } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { agreementReply, boot, type Booted } from "./helper";

let t: Booted;
let pages: http.Server, pagesBase = "";
beforeAll(async () => {
  t = await boot();
  pages = http.createServer((req, res) => {
    if (req.url === "/returns") { res.setHeader("content-type", "text/html; charset=utf-8"); return res.end(`<html><head><title>Gift cards &amp; vouchers</title></head><body><nav>Home | Shop | Contact</nav><main><h1>Gift cards</h1><p>Gift cards are valid for two years from the day of purchase.</p><script>alert("x")</script><p>They cannot be exchanged for cash.</p></main><footer>Copyright</footer></body></html>`); }
    if (req.url === "/plain") { res.setHeader("content-type", "text/plain"); return res.end("Parking is free behind the shop."); }
    if (req.url === "/moved") { res.statusCode = 302; res.setHeader("location", "http://169.254.169.254/latest/meta-data"); return res.end(); }
    if (req.url === "/big") { res.setHeader("content-type", "text/html"); return res.end("<p>" + "x".repeat(2_100_000) + "</p>"); }
    if (req.url === "/image") { res.setHeader("content-type", "image/png"); return res.end("not really"); }
    res.statusCode = 404; res.end("no");
  });
  await new Promise<void>((r) => pages.listen(0, "127.0.0.1", () => r()));
  pagesBase = `http://127.0.0.1:${(pages.address() as AddressInfo).port}`;
});
afterAll(async () => { await new Promise((r) => pages.close(() => r(null))); await t.stop(); });

const KEY = "demo-harbor-bikes";
const b64 = (s: string | Uint8Array) => Buffer.from(s).toString("base64");
const articleByTitle = async (title: string) => (await t.rowsA(`SELECT * FROM articles WHERE title = $1`, [title]))[0];

/** A small real PDF with one page of text, built by hand so the test needs no file on disk. */
function makePdf(lines: string[]): Uint8Array {
  const stream = `BT /F1 12 Tf 72 720 Td ${lines.map((l, i) => `${i ? "0 -18 Td " : ""}(${l.replace(/[()\\]/g, "\\$&")}) Tj`).join(" ")} ET`;
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let out = "%PDF-1.4\n"; const offsets: number[] = [];
  objs.forEach((o, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(out);
}

describe("articles with versions (task 43)", () => {
  it("every save keeps the version before it, with who saved it; a draft is not used by the answerer until it is live", async () => {
    const made = (await t.call(t.cookieA, "/api/desk/articles", { title: "Bike hire", body: "We hire city bikes for 25 dollars a day.", state: "draft" })).body.id as number;
    expect((await t.pub("/api/public/chat", { key: KEY, visitorKey: "visitor-k43-0001", message: "Do you hire city bikes?" })).body.needsPerson).toBe(true);
    await t.call(t.cookieA, "/api/desk/articles", { id: made, title: "Bike hire", body: "We hire city bikes for 30 dollars a day.", state: "live" });
    expect((await t.pub("/api/public/chat", { key: KEY, visitorKey: "visitor-k43-0002", message: "Do you hire city bikes?" })).body.reply).toContain("30 dollars");
    const versions = (await t.call(t.cookieA, `/api/desk/articles/${made}/versions`)).body.versions as Array<any>;
    expect(versions.map((v) => [v.version, v.state, v.saved_by, v.body])).toEqual([[2, "live", "Maya", "We hire city bikes for 30 dollars a day."], [1, "draft", "Maya", "We hire city bikes for 25 dollars a day."]]);
  });

  it("restoring a version that was a draft leaves the article a draft, so nothing goes public by a restore", async () => {
    const { saveArticle, restoreVersion, publicArticles } = await import("../src/server/knowledge");
    const id = await saveArticle(t.accountA, { title: "Quokka hire", body: "Quokka hire is planned.", state: "draft" });
    await saveArticle(t.accountA, { id, title: "Quokka hire", body: "Quokka hire is here.", state: "live" });
    expect((await publicArticles(t.accountA)).some((a: any) => a.id === id)).toBe(true);
    await restoreVersion(t.accountA, id, 1, "Maya");
    expect((await t.rowsA(`SELECT state FROM articles WHERE id = $1`, [id]))[0].state).toBe("draft");
    expect((await publicArticles(t.accountA)).some((a: any) => a.id === id)).toBe(false);
  });

  it("restoring an old version makes a new version, the search uses the restored words, and nothing is lost", async () => {
    const id = (await articleByTitle("Bike hire")).id;
    await t.call(t.cookieA, "/api/desk/articles", { id, title: "Bike hire", body: "We no longer hire bikes.", state: "live" });
    const out = (await t.call(t.cookieA, `/api/desk/articles/${id}/restore`, { version: 2 })).body;
    expect(out).toEqual({ ok: true, version: 4 });
    expect((await articleByTitle("Bike hire")).body).toBe("We hire city bikes for 30 dollars a day.");
    expect((await t.pub("/api/public/chat", { key: KEY, visitorKey: "visitor-k43-0003", message: "Do you hire city bikes?" })).body.reply).toContain("30 dollars");
    expect(((await t.call(t.cookieA, `/api/desk/articles/${id}/versions`)).body.versions as Array<any>).length).toBe(4);
    expect((await t.call(t.cookieA, `/api/desk/articles/${id}/restore`, { version: 99 })).status).toBe(404);
    expect((await t.call(t.cookieB, `/api/desk/articles/${id}/versions`)).body.versions).toEqual([]);
    expect((await t.call(t.cookieB, `/api/desk/articles/${id}/restore`, { version: 1 })).status).toBe(404);
  });

  it("a long article is kept whole: nothing is cut off the end", async () => {
    const body = `${"Every word of this long guide is kept. ".repeat(8000)}The last line says the guide ends here.`;
    const id = (await t.call(t.cookieA, "/api/desk/articles", { title: "A very long guide", body, state: "draft" })).body.id;
    expect((await t.rowsA(`SELECT body FROM articles WHERE id = $1`, [id]))[0].body).toBe(body);
  });

  it("refuses an article with no title or no body", async () => {
    expect((await t.call(t.cookieA, "/api/desk/articles", { title: "", body: "x" })).status).toBe(400);
    expect((await t.call(t.cookieA, "/api/desk/articles", { title: "x", body: "  " })).status).toBe(400);
  });
});

describe("import from files (task 44)", () => {
  it("Markdown: the first heading is the title, the marks are dropped, and it arrives as a draft", async () => {
    const md = "# Trade-in policy\n\nWe take **used bikes** in part exchange. See [the form](https://example.com/form).\n\n## What we need\n\n- The original receipt\n- A photo of the frame number\n";
    const out = (await t.call(t.cookieA, "/api/desk/articles/import", { name: "trade-in.md", contentBase64: b64(md) })).body;
    expect(out).toMatchObject({ ok: true, title: "Trade-in policy", state: "draft" });
    const a = await articleByTitle("Trade-in policy");
    expect(a.state).toBe("draft"); expect(a.source).toBe("file: trade-in.md");
    expect(a.body).toBe("We take used bikes in part exchange. See the form.\n\nWhat we need\n\n- The original receipt\n- A photo of the frame number");
  });

  it("Markdown: marks are dropped, but an email address, a file name and a sum keep every character", async () => {
    const { readFile } = await import("../src/server/imports");
    const body = async (md: string) => (await readFile("a.md", Buffer.from(md))).body;
    expect(await body("# T\nWrite to front_desk@shop.example or repair_desk@shop.example about order_form_2.pdf. 2 * 3 * 4 is 24.")).toBe("Write to front_desk@shop.example or repair_desk@shop.example about order_form_2.pdf. 2 * 3 * 4 is 24.");
    expect(await body("# T\n**Bold**, __bold__, *slanted*, _slanted_ and ***both***.")).toBe("Bold, bold, slanted, slanted and both.");
  });

  it("plain text: the file name is the title", async () => {
    const out = (await t.call(t.cookieA, "/api/desk/articles/import", { name: "winter_opening-hours.txt", contentBase64: b64("In January we close at 4pm.\r\n\r\n\r\n\r\nWe are closed on 1 January.") })).body;
    expect(out.title).toBe("winter opening hours");
    expect((await articleByTitle("winter opening hours")).body).toBe("In January we close at 4pm.\n\nWe are closed on 1 January.");
  });

  it("PDF: the words on the page become the article", async () => {
    const out = (await t.call(t.cookieA, "/api/desk/articles/import", { name: "Helmet fitting guide.pdf", contentBase64: b64(makePdf(["Measure around your head above the ears.", "A helmet should sit level and feel snug."])) })).body;
    expect(out).toMatchObject({ ok: true, title: "Helmet fitting guide" });
    const body = (await articleByTitle("Helmet fitting guide")).body as string;
    expect(body).toContain("Measure around your head above the ears.");
    expect(body).toContain("A helmet should sit level and feel snug.");
  });

  it("an imported article answers nothing until a person makes it live", async () => {
    const a = await articleByTitle("Helmet fitting guide");
    const ask = async (v: string) => (await t.pub("/api/public/chat", { key: KEY, visitorKey: v, message: "How should a helmet sit on my head?" })).body;
    expect((await ask("visitor-k44-0001")).needsPerson).toBe(true);
    await t.call(t.cookieA, "/api/desk/articles", { id: a.id, title: a.title, body: a.body, state: "live" });
    expect((await ask("visitor-k44-0002")).source).toBe("Helmet fitting guide");
  });

  it("refuses other kinds of file, binary posing as text, an empty PDF and a file over the limit", async () => {
    const tryIt = async (name: string, content: string | Uint8Array) => (await t.call(t.cookieA, "/api/desk/articles/import", { name, contentBase64: b64(content) })).body;
    expect((await tryIt("macro.docm", "x")).why).toMatch(/Only \.md, \.txt and \.pdf/);
    expect((await tryIt("run.exe", "x")).ok).toBe(false);
    expect((await tryIt("notes.txt", new Uint8Array([72, 105, 0, 1, 2]))).why).toMatch(/does not look like text/);
    expect((await tryIt("broken.pdf", "this is not a pdf")).ok).toBe(false);
    expect((await tryIt("huge.txt", "y".repeat(2_000_001))).why).toMatch(/too large/);
    expect((await t.rowsA(`SELECT 1 FROM articles WHERE title IN ('macro','run','notes','broken','huge')`)).length).toBe(0);
  });
});

describe("import from a web address (task 45)", () => {
  it("reads the main content of a page, drops menus, footers and scripts, and saves it as a draft", async () => {
    const { fromUrl, importArticle } = await import("../src/server/imports");
    const got = await fromUrl(`${pagesBase}/returns`, { allowPrivateForTests: true });
    expect(got).toEqual({ title: "Gift cards & vouchers", body: "Gift cards\nGift cards are valid for two years from the day of purchase.\nThey cannot be exchanged for cash.", source: `${pagesBase}/returns` });
    const id = await importArticle(t.accountA, got, "Maya");
    expect((await t.rowsA(`SELECT state, source FROM articles WHERE id = $1`, [id]))[0]).toEqual({ state: "draft", source: `${pagesBase}/returns` });
    expect((await fromUrl(`${pagesBase}/plain`, { allowPrivateForTests: true })).body).toBe("Parking is free behind the shop.");
  });

  it("knows which addresses are private", async () => {
    const { isPublicIp } = await import("../src/server/imports");
    for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "::1", "::", "fc00::1", "fd12:3456::1", "fe80::1", "::ffff:127.0.0.1", "::ffff:10.0.0.1", "not-an-ip"]) expect(isPublicIp(ip), ip).toBe(false);
    for (const ip of ["93.184.216.34", "8.8.8.8", "172.15.0.1", "172.32.0.1", "2606:2800:220:1:248:1893:25c8:1946", "::ffff:8.8.8.8"]) expect(isPublicIp(ip), ip).toBe(true);
  });

  it("knows a private address written in IPv6, and leaves public ones alone", async () => {
    const { isPublicIp } = await import("../src/server/imports");
    for (const ip of ["::7f00:1", "64:ff9b::7f00:1", "64:ff9b::a00:1", "fec0::1", "2002:7f00:1::", "2001:0:1::1", "2001::1"]) expect(isPublicIp(ip), ip).toBe(false);
    for (const ip of ["2606:4700:4700::1111", "2001:4860:4860::8888", "64:ff9b::808:808"]) expect(isPublicIp(ip), ip).toBe(true);
  });

  it("refuses a private address, a name that resolves to one, a redirect, another scheme, a login in the address, a non-page and a page that is too large", async () => {
    const { fromUrl } = await import("../src/server/imports");
    await expect(fromUrl(`${pagesBase}/returns`)).rejects.toThrow(/private network/);
    await expect(fromUrl("http://[::1]:9/x")).rejects.toThrow(/private network/);
    await expect(fromUrl("http://docs.example.com/x", { lookup: async () => ["93.184.216.34", "10.0.0.5"] })).rejects.toThrow(/private network/);
    await expect(fromUrl("http://docs.example.com/x", { lookup: async () => [] })).rejects.toThrow(/could not be found/);
    await expect(fromUrl(`${pagesBase}/moved`, { allowPrivateForTests: true })).rejects.toThrow(/redirects/);
    await expect(fromUrl("file:///etc/passwd")).rejects.toThrow(/Only http and https/);
    await expect(fromUrl("ftp://example.com/a.txt")).rejects.toThrow(/Only http and https/);
    await expect(fromUrl("http://user:pass@example.com/")).rejects.toThrow(/user name or password/);
    await expect(fromUrl("not a url")).rejects.toThrow(/not a web address/);
    await expect(fromUrl(`${pagesBase}/image`, { allowPrivateForTests: true })).rejects.toThrow(/not a web page/);
    await expect(fromUrl(`${pagesBase}/big`, { allowPrivateForTests: true })).rejects.toThrow(/too large/);
    await expect(fromUrl(`${pagesBase}/missing`, { allowPrivateForTests: true })).rejects.toThrow(/answered 404/);
    // A page that does not state its length is stopped while it is read, not after it has all been taken in.
    let given = 0;
    const endless = new ReadableStream<Uint8Array>({ pull(c) { given += 100_000; if (given > 20_000_000) c.close(); else c.enqueue(new Uint8Array(100_000).fill(121)); } });
    const fetchImpl = (async () => new Response(endless, { status: 200, headers: { "content-type": "text/plain" } })) as unknown as typeof fetch;
    await expect(fromUrl("http://docs.example.com/x", { allowPrivateForTests: true, fetchImpl })).rejects.toThrow(/too large/);
    expect(given).toBeLessThan(3_000_000);
  });

  it("the staff API has no way to switch the private-address check off", async () => {
    const out = await t.call(t.cookieA, "/api/desk/articles/import", { url: `${pagesBase}/returns`, allowPrivateForTests: true });
    expect(out.status).toBe(400);
    expect(out.body.why).toMatch(/private network/);
  });
});

describe("word search in Postgres (task 46)", () => {
  const KNOWN: Array<[string, string | null]> = [
    ["What are your opening hours?", "Opening hours"],
    ["are you open on sundays", "Opening hours"],
    ["Is the shop closed on public holidays?", "Opening hours"],
    ["I want to return an item", "Returns"],
    ["returning an unused helmet, is a refund possible", "Returns"],
    ["Do you ship parts?", "Shipping"],
    ["can you post accessories to me, when do orders leave", "Shipping"],
    ["Hi there. I bought a bike in March. Do you ship complete bikes?", "Shipping"],
    ["How long does a standard service take?", "Repairs and service"],
    ["do you fix punctures while I wait", "Repairs and service"],
    ["how long is the frame warranty", "Warranty"],
    ["does the warranty cover crashes", "Warranty"],
    ["Do you rent kayaks?", null],
    ["What is your favourite colour?", null],
    ["hello", null],
    ["", null],
  ];
  it("finds the right article for known questions, by word stems, and finds nothing for questions it cannot answer", async () => {
    const { search, MIN_SCORE } = await import("../src/server/knowledge");
    for (const [question, want] of KNOWN) {
      const top = (await search(t.accountA, question))[0];
      const got = top && top.score >= MIN_SCORE ? top.title : null;
      expect(got, question).toBe(want);
    }
  });

  it("matches word forms the article does not use, and stays inside the account", async () => {
    const { search } = await import("../src/server/knowledge");
    expect((await search(t.accountA, "shipped orders"))[0].title).toBe("Shipping");
    expect((await search(t.accountA, "custom printing on notebooks"))).toEqual([]);
    expect((await search(t.accountB, "custom printing on notebooks"))[0].title).toBe("Custom printing");
  });
});

describe("answers show their source (task 48)", () => {
  it("a chat answer carries the article and the passage it used, in the thread and for the visitor", async () => {
    const r = (await t.pub("/api/public/chat", { key: KEY, visitorKey: "visitor-k48-0001", message: "does the warranty cover crashes" })).body;
    expect(r.source).toBe("Warranty");
    const conv = (await t.rowsA(`SELECT id FROM conversations WHERE visitor_key = 'visitor-k48-0001'`))[0].id;
    const ai = ((await t.call(t.cookieA, `/api/desk/conversations/${conv}`)).body.messages as Array<any>).find((m) => m.sender === "ai");
    expect(ai.source_article_id).toBe((await articleByTitle("Warranty")).id);
    expect(ai.source_passage).toBe("The warranty does not cover wear, crashes or bikes serviced with non-standard parts.");
  });

  it("a draft carries the article and the passage it used", async () => {
    const r = await t.mailIn({ from: "k48@example.com", text: "does the warranty cover crashes" });
    const d = (await t.call(t.cookieA, `/api/desk/conversations/${r.body.conversationId}`)).body.drafts[0];
    expect(d).toMatchObject({ source_title: "Warranty", source_passage: "The warranty does not cover wear, crashes or bikes serviced with non-standard parts." });
  });
});

describe("an answer the articles do not back is refused (task 49)", () => {
  const withModel = async (reply: string, run: () => Promise<void>) => {
    const { setModelFetchForTests } = await import("../src/server/model");
    process.env.ANTHROPIC_API_KEY = "made-up-key-for-a-fake-server";
    setModelFetchForTests((async (_u: unknown, init?: RequestInit) => new Response(JSON.stringify({ content: [{ type: "text", text: agreementReply(JSON.parse(String(init?.body))) ?? reply }] }), { status: 200 })) as typeof fetch);
    try { await run(); } finally { delete process.env.ANTHROPIC_API_KEY; setModelFetchForTests(null); }
  };
  const ask = async (v: string, message: string) => (await t.pub("/api/public/chat", { key: KEY, visitorKey: v, message })).body;

  it("with no passage found, nothing is asked of the model and the visitor is told a person will reply", async () => {
    await withModel("We rent kayaks for 20 dollars.", async () => {
      const r = await ask("visitor-k49-0001", "Do you rent kayaks?");
      expect(r.reply).toMatch(/do not know/); expect(r.reply).not.toContain("20 dollars"); expect(r.needsPerson).toBe(true);
    });
  });

  it("a model answer that stays inside the passage is given", async () => {
    await withModel("You can return an unused item within 30 days if you have the receipt. The refund goes to the card you paid with.", async () => {
      const r = await ask("visitor-k49-0002", "Can I return an unused item?");
      expect(r.reply).toContain("within 30 days"); expect(r.source).toBe("Returns"); expect(r.needsPerson).toBe(false);
    });
  });

  it("a model answer that adds something the articles do not say is replaced by 'I do not know', and the refusal is recorded", async () => {
    await withModel("You can return an unused item within 30 days. We also offer free home collection by courier for every return.", async () => {
      const r = await ask("visitor-k49-0003", "Can I return an unused item?");
      expect(r.reply).toMatch(/do not know/); expect(r.reply).not.toMatch(/courier/); expect(r.needsPerson).toBe(true);
      const conv = (await t.rowsA(`SELECT id FROM conversations WHERE visitor_key = 'visitor-k49-0003'`))[0].id;
      const refused = (await t.rowsA(`SELECT detail FROM audit WHERE conversation_id = $1 AND action = 'ai_answer_refused'`, [conv]))[0].detail;
      expect(refused.sentences).toEqual(["We also offer free home collection by courier for every return"]);
      expect((await t.rowsA(`SELECT 1 FROM messages WHERE conversation_id = $1 AND body ILIKE '%courier%'`, [conv])).length).toBe(0);
    });
  });

  it("an invented number is refused even when every other word matches", async () => {
    await withModel("You can return an unused item within 90 days with the receipt for a full refund.", async () => {
      const r = await ask("visitor-k49-0004", "Can I return an unused item?");
      expect(r.reply).toMatch(/do not know/); expect(r.reply).not.toContain("90");
    });
  });

  it("a draft keeps its words but lists the unsupported sentence for the person who reads it", async () => {
    await withModel("Hi Kay,\n\nYou can return an unused item within 30 days with the receipt. We will also send you a prepaid courier label today.\n\nHarbor Bikes", async () => {
      const r = await t.mailIn({ from: "Kay <k49@example.com>", text: "Can I return an unused item?" });
      const d = (await t.call(t.cookieA, `/api/desk/conversations/${r.body.conversationId}`)).body.drafts[0];
      expect(d.body).toContain("prepaid courier label");
      expect(d.unsupported).toEqual(["We will also send you a prepaid courier label today"]);
      expect((await t.rowsA(`SELECT 1 FROM outbox WHERE recipient = 'k49@example.com'`)).length).toBe(0);
    });
  });
});

describe("the public help page (task 53)", () => {
  it("lists live articles only, never a draft, and never another account's", async () => {
    await t.call(t.cookieA, "/api/desk/articles", { title: "Secret price list", body: "Staff discount is 40 percent.", state: "draft" });
    const got = (await t.pub(`/api/public/help?key=${KEY}`)).body;
    expect(got.business).toBe("Harbor Bikes");
    const titles = (got.articles as Array<{ title: string }>).map((a) => a.title);
    for (const want of ["Opening hours", "Returns", "Shipping", "Repairs and service", "Warranty"]) expect(titles).toContain(want);
    expect(titles).not.toContain("Secret price list"); expect(titles).not.toContain("Trade-in policy"); expect(titles).not.toContain("Custom printing");
    expect(JSON.stringify(got)).not.toContain("40 percent");
    const live = (await t.rowsA(`SELECT count(*)::int n FROM articles WHERE state = 'live'`))[0].n;
    expect(titles.length).toBe(live);
  });

  it("searches the live articles, finds nothing in drafts, and refuses an unknown key", async () => {
    const titles = async (q: string) => ((await t.pub(`/api/public/help?key=${KEY}&q=${encodeURIComponent(q)}`)).body.articles as Array<{ title: string }>).map((a) => a.title);
    expect((await titles("refund"))[0]).toBe("Returns");
    expect(await titles("staff discount")).toEqual([]);
    expect(await titles("kayak")).toEqual([]);
    expect((await t.pub(`/api/public/help?key=no-such-key-here`)).status).toBe(404);
    const page = await (await fetch(`${t.base}/help.html`)).text();
    expect(page).not.toMatch(/innerHTML/);
  });
});

describe("the account's own word list, and words that ask but name nothing (task 213)", () => {
  const ask = async (q: string, visitor: string) => { t.limiters.chat.reset(); return (await t.pub("/api/public/chat", { key: "demo-harbor-bikes", visitorKey: visitor, message: q })).body; };

  it("the two questions the demo could not answer are answered now, from the right article", async () => {
    // "helmet" is not in any article; the shop's word list says a helmet is an item.
    expect(await ask("Can I return a helmet?", "word-list-visitor-00001")).toMatchObject({ source: "Returns", needsPerson: false });
    // "get" asks but names nothing, so the question is judged on "refund".
    expect(await ask("Can I get a refund?", "word-list-visitor-00002")).toMatchObject({ source: "Returns", needsPerson: false });
    // A phrase in the question, a single word in the article.
    expect(await ask("How do I get my money back?", "word-list-visitor-00003")).toMatchObject({ source: "Returns" });
    // Still no guessing: something the articles do not cover is not answered, with or without the list.
    expect((await ask("Do you rent kayaks?", "word-list-visitor-00004")).source).toBeNull();
    expect((await ask("Can I return a kayak?", "word-list-visitor-00005")).source).toBeNull();

  });

  it("the list changes what is found, not what is said, and only for the account that wrote it", async () => {
    const out = await ask("Can I return a lock?", "word-list-visitor-00007");
    expect(out.reply).toBe("You can return an unused item within 30 days with the receipt for a full refund to the card you paid with.");
    const { search } = await import("../src/server/knowledge");
    expect((await search(t.accountA, "Can I return a helmet?"))[0]).toMatchObject({ title: "Returns" });
    expect((await search(t.accountA, "Can I return a helmet?"))[0].score).toBeGreaterThanOrEqual(0.5);
    // The other account has no such list: the same question finds nothing good enough there.
    expect((await search(t.accountB, "Can I return a helmet?")).filter((p) => p.score >= 0.5)).toEqual([]);
    expect((await t.call(t.cookieB, "/api/desk/word-list")).body).toEqual({ groups: [] });
    expect((await t.call(t.cookieA, "/api/desk/word-list")).body.groups).toEqual([["item", "helmet", "lock", "light", "pump", "bell"], ["refund", "money back"]]);
  });

  it("is saved from the Knowledge page, tidied, and refuses a line that says nothing", async () => {
    const save = (groups: unknown) => t.call(t.cookieA, "/api/desk/word-list", { groups }).then((r) => r.body);
    expect(await save([["Tyre", " tire ", "TYRE"], "puncture, flat , flat tyre"])).toMatchObject({ ok: true, groups: [["tyre", "tire"], ["puncture", "flat", "flat tyre"]] });
    expect(await save([["alone"]])).toMatchObject({ ok: false, why: expect.stringMatching(/alone on its line/) });
    expect(await save([Array.from({ length: 13 }, (_, i) => `w${i}`)])).toMatchObject({ ok: false });
    expect(await save([["a", "x".repeat(41)]])).toMatchObject({ ok: false });
    expect(await save("refund, money back")).toMatchObject({ ok: false });
    expect(await save([])).toMatchObject({ ok: true, groups: [] });
    // With the list emptied, the helmet question is unknown again: it was the list that found it.
    expect((await ask("Can I return a helmet?", "word-list-visitor-00008")).source).toBeNull();
    expect((await save([["item", "helmet", "lock", "light", "pump", "bell"], ["refund", "money back"]])).ok).toBe(true);
    const { refusal } = await import("../src/server/roles");
    expect(refusal("agent", "POST", "/word-list")).toBeTruthy();
    expect(refusal("agent", "GET", "/word-list")).toBeNull();
  });

  it("scoring: a listed word counts only when another whole phrase of its line is in the passage", async () => {
    const { scoreLexemes } = await import("../src/server/knowledge");
    const alt = new Map([["helmet", [["item"]]], ["refund", [["money", "back"]]]]);
    expect(scoreLexemes([], ["return", "helmet"], ["return", "unus", "item", "day"], [], alt)).toBeGreaterThanOrEqual(1);
    expect(scoreLexemes([], ["return", "helmet"], ["return", "unus", "item", "day"], [])).toBeLessThan(0.5); // without the list
    expect(scoreLexemes([], ["refund", "late"], ["money", "back", "late"], [], alt)).toBeGreaterThanOrEqual(1);
    expect(scoreLexemes([], ["refund", "late"], ["money", "late"], [], alt)).toBeLessThan(0.5); // half a phrase is not the phrase
    // One word found only through the list is not enough to answer on: "I need to know about a helmet" is not a
    // question about returns just because a helmet is an "item". With a word of its own in the passage, it is.
    expect(scoreLexemes([], ["need", "know", "helmet"], ["return", "unus", "item", "day"], [], alt)).toBeLessThan(0.5);
    expect(scoreLexemes([], ["need", "know", "helmet"], ["helmet", "fit", "snug"], [], alt)).toBeGreaterThanOrEqual(1);
    // Filler words are left out, but a question made only of them is still judged on them.
    expect(scoreLexemes([], ["get", "refund"], ["refund", "card"], [])).toBeGreaterThanOrEqual(1);
    expect(scoreLexemes([], ["get", "need"], ["refund", "card"], [])).toBe(0);
  });
});

describe("try a question: what the chat would say right now, and why (task 219)", () => {
  const tryIt = (question: string, cookie = t.cookieA) => t.call(cookie, "/api/desk/try-question", { question }).then((r) => r.body);

  it("gives the answer and the article for a question the articles cover, with the search's working", async () => {
    const before = { conversations: (await t.rowsA(`SELECT 1 FROM conversations`)).length, messages: (await t.rowsA(`SELECT 1 FROM messages`)).length, audit: (await t.rowsA(`SELECT 1 FROM audit`)).length };
    const out = await tryIt("How long is the warranty on a frame?");
    expect(out).toMatchObject({ would_answer: true, from: "Warranty" });
    expect(out.answer).toMatch(/five year warranty/);
    expect(out.why).toBe('Answered from "Warranty".');
    // Two of its three words are in the passage, which is enough; the working says which one was not.
    expect(out.search.passages[0]).toMatchObject({ title: "Warranty", enough: true, missing: ["long"] });
    expect(out.search.words).toEqual(expect.arrayContaining(["warranti", "frame"]));
    // Trying a question files nothing: no conversation, no message, no line in the trail.
    expect({ conversations: (await t.rowsA(`SELECT 1 FROM conversations`)).length, messages: (await t.rowsA(`SELECT 1 FROM messages`)).length, audit: (await t.rowsA(`SELECT 1 FROM audit`)).length }).toEqual(before);
  });

  it("says why a question would not be answered: nothing found, not enough found, a listed subject, or a request for a person", async () => {
    const none = await tryIt("Do you rent kayaks?");
    expect(none).toMatchObject({ would_answer: false, answer: null, from: null });
    expect(none.why).toMatch(/^No live article has any of these words: (rent, kayak|kayak, rent)\./);
    const part = await tryIt("Can I return a kayak?");
    expect(part.would_answer).toBe(false);
    expect(part.why).toMatch(/The closest is "Returns", but it does not cover enough of the question: it has nothing for "kayak"/);
    expect(part.search.passages[0]).toMatchObject({ title: "Returns", enough: false, missing: ["kayak"] });
    await t.call(t.cookieA, "/api/desk/rules", { tone: "", neverSay: [], alwaysPerson: ["legal"], webChatMode: "answer" });
    expect((await tryIt("I want legal advice about my warranty")).why).toMatch(/mentions "legal", which is on your "always a person" list/);
    expect((await tryIt("Can I talk to a real person?")).why).toMatch(/asks for a person/);
    expect((await tryIt("   ")).why).toBe("Type a question.");
    await t.call(t.cookieA, "/api/desk/rules", { tone: "", neverSay: [], alwaysPerson: [], webChatMode: "answer" });
  });

  it("says when the account's own word list is what found the answer, and leaves out words that name nothing", async () => {
    const out = await tryIt("Can I get my money back for a helmet?");
    expect(out).toMatchObject({ would_answer: true, from: "Returns" });
    expect(out.why).toMatch(/with your own word list standing in for/);
    expect(out.search.left_out).toEqual(["get"]);
    expect(out.search.through_word_list).toEqual(expect.arrayContaining(["helmet", "money", "back"]));
  });

  it("is for the people who answer: an agent may use it, a read-only person may not, and it stays inside the account", async () => {
    const { refusal } = await import("../src/server/roles");
    expect(refusal("agent", "POST", "/try-question")).toBeNull();
    expect(refusal("read_only", "POST", "/try-question")).toBeTruthy();
    const other = await tryIt("How long is the warranty on a frame?", t.cookieB);
    expect(other.would_answer).toBe(false); // the other account's articles say nothing of frames
    expect(JSON.stringify(other)).not.toMatch(/five year/);
  });
});

