/**
 * Loading a builder's own code at start-up. `INBOX_PLUGINS` is a comma-separated list of files. Each file's default
 * export is called once with the few things a plug-in may use. Today that is one thing: adding a channel.
 *
 * A plug-in runs inside the server with the server's powers, so only whoever runs the server can name one. What a
 * channel plug-in cannot do is skip the shared rules: filing, opt-outs, the send door, send-once and the audit trail
 * sit above the plug-in shape (see channels.ts).
 */
import path from "node:path";
import { pathToFileURL } from "node:url";
import { registerChannel, type ChannelPlugin } from "./channels";

export type PluginApi = { registerChannel(plugin: ChannelPlugin): void };

export async function loadPlugins(list: string | undefined = process.env.INBOX_PLUGINS): Promise<string[]> {
  const loaded: string[] = [];
  for (const file of String(list ?? "").split(",").map((s) => s.trim()).filter(Boolean)) {
    const full = path.resolve(file);
    // By file address first (needed on Windows); then by plain path, which some loaders want when the path has a space in it.
    const mod = await import(pathToFileURL(full).href).catch(() => import(full)).catch((e) => { throw new Error(`The plug-in ${file} could not be loaded: ${(e as Error).message}`); });
    if (typeof mod.default !== "function") throw new Error(`The plug-in ${file} has no default export to call.`);
    const added: string[] = [];
    await mod.default({ registerChannel: (p: ChannelPlugin) => { registerChannel(p); added.push(p.name); } } satisfies PluginApi);
    loaded.push(...added.map((n) => `${n} (from ${file})`));
  }
  return loaded;
}
