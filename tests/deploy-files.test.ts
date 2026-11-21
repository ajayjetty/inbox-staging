import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import * as yaml from "js-yaml";

const envSource = readFileSync("src/server/env.ts", "utf8") + readFileSync("src/server/channels.ts", "utf8") + readFileSync("src/server/main.ts", "utf8") + readFileSync("src/server/plugins.ts", "utf8");
const knows = (name: string) => envSource.includes(`"${name}"`) || envSource.includes(`.${name}`);

describe("the files for running Inbox somewhere else (tasks 173 and 184)", () => {
  const compose = yaml.load(readFileSync("compose.yaml", "utf8")) as any;
  const render = yaml.load(readFileSync("examples/deploy/render.yaml", "utf8")) as any;
  const docker = readFileSync("Dockerfile", "utf8");

  it("the compose file starts a Postgres server and the desk, waits for the database, and listens on this machine only", () => {
    expect(Object.keys(compose.services).sort()).toEqual(["db", "inbox"]);
    expect(compose.services.db.image).toMatch(/^postgres:\d+$/);
    expect(compose.services.db.volumes[0]).toMatch(/^inbox-db:/);
    expect(compose.volumes).toHaveProperty("inbox-db");
    expect(compose.services.inbox.depends_on.db.condition).toBe("service_healthy");
    expect(compose.services.inbox.ports).toEqual(["127.0.0.1:4100:4100"]);
    expect(compose.services.inbox.environment.DATABASE_URL).toBe("postgres://inbox:${POSTGRES_PASSWORD}@db:5432/inbox");
  });

  it("no secret is written into any of the files: each is asked for, or made by the host", () => {
    expect(compose.services.db.environment.POSTGRES_PASSWORD).toMatch(/^\$\{POSTGRES_PASSWORD:\?/);
    expect(compose.services.inbox.environment.INBOX_SECRET).toMatch(/^\$\{INBOX_SECRET:\?/);
    const vars = Object.fromEntries(render.services[0].envVars.map((v: any) => [v.key, v]));
    expect(vars.INBOX_SECRET).toEqual({ key: "INBOX_SECRET", generateValue: true });
    expect(vars.DATABASE_URL.fromDatabase).toEqual({ name: "inbox-db", property: "connectionString" });
    for (const k of ["ANTHROPIC_API_KEY", "INBOX_METRICS_TOKEN", "INBOX_PUBLIC_URL"]) expect(vars[k]).toEqual({ key: k, sync: false });
    for (const text of [docker, readFileSync("compose.yaml", "utf8"), readFileSync("examples/deploy/render.yaml", "utf8")]) expect(text).not.toMatch(/(SECRET|PASSWORD|TOKEN|KEY)\s*[:=]\s*["']?[A-Za-z0-9+/_-]{16,}/);
    // Real sending is never switched on by a deploy file.
    expect(vars.INBOX_LIVE_SEND).toBeUndefined();
    expect(compose.services.inbox.environment.INBOX_LIVE_SEND).toBe("${INBOX_LIVE_SEND:-}");
    expect(docker).not.toMatch(/INBOX_LIVE_SEND/);
  });

  it("every setting the files pass is one the server reads", () => {
    const names = [...Object.keys(compose.services.inbox.environment), ...render.services[0].envVars.map((v: any) => v.key), ...[...docker.matchAll(/\b(INBOX_[A-Z_]+|PORT)=/g)].map((m) => m[1])];
    expect(names.length).toBeGreaterThan(12);
    expect([...new Set(names)].filter((n) => !knows(n))).toEqual([]);
  });

  it("the container runs as an ordinary user, checks its own health at the address the server has, and starts the server", async () => {
    expect(docker).toMatch(/^FROM node:22/m);
    expect(docker).toMatch(/^USER node$/m);
    expect(docker).toMatch(/HEALTHCHECK[\s\S]*\/healthz/);
    expect(docker).toMatch(/CMD \["node_modules\/\.bin\/tsx", "src\/server\/main\.ts"\]/);
    expect(docker).toMatch(/npm ci --omit=dev/);
    // tsx is needed at run time, so it must not be a development-only package.
    const pkg = JSON.parse(readFileSync("package.json", "utf8"));
    for (const need of ["tsx", "pg", "express", "@electric-sql/pglite"]) expect(pkg.dependencies[need], need).toBeTruthy();
    for (const dir of ["src", "public", "scripts", "clients", "tools", "examples"]) expect(docker, dir).toMatch(new RegExp(`COPY ${dir} \\./${dir}`));
    expect(render.services[0]).toMatchObject({ type: "web", runtime: "docker", healthCheckPath: "/healthz", dockerfilePath: "./Dockerfile" });
    expect(render.databases[0].name).toBe("inbox-db");
    // The health address really is there.
    expect(readFileSync("src/server/app.ts", "utf8")).toContain('app.get("/healthz"');
  });

  // Only when asked to go online: check the one-click file against the host's own published schema, as fetched today.
  it.runIf(process.env.INBOX_TEST_ONLINE === "yes")("the one-click file is valid against the host's published schema", async () => {
    const Ajv = (await import("ajv/dist/2020.js" as string)).default;
    const schema = await (await fetch("https://render.com/schema/render.yaml.json")).json();
    const validate = new Ajv({ strict: false, allErrors: true, logger: false }).compile(schema);
    expect(validate(render), JSON.stringify(validate.errors?.slice(0, 5))).toBe(true);
    const broken = JSON.parse(JSON.stringify(render)); broken.services[0].plan = "enormous";
    expect(validate(broken)).toBe(false);
  });
});
