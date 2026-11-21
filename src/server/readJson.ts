/**
 * Read the JSON answer of an outside service. An answer that is not JSON is not treated as an empty one: it comes
 * back as a message saying so, which every caller shows or records as the reason for the failure.
 */
export async function readJson<T extends object>(resp: Response): Promise<T & { message?: string; notJson?: true }> {
  const text = await resp.text();
  try { return JSON.parse(text); }
  catch { return { notJson: true, message: `The answer (HTTP ${resp.status}) was not JSON: ${text.slice(0, 120)}` } as T & { message?: string; notJson?: true }; }
}
