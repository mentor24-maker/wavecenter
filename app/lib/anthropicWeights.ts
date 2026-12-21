/**
 * Asks Anthropic's model how heavy each word of a Word cloud should be
 * (WC-349), by the plain HTTPS Messages API
 * (https://docs.anthropic.com/en/api/messages), so it works on any host
 * (engineering rule 11). No SDK.
 *
 * Server only. The key, `ANTHROPIC_API_KEY`, is read when a suggestion is
 * asked for and never goes to the browser (engineering rule 3). Without it,
 * or when the model fails or answers badly, the result says so in plain
 * words and the caller leaves the weights alone (rule 6). The key is never
 * put in an error message.
 */
import { readSiteWordCloudWeights, siteWordCloudWeightPrompt } from "../../core/siteWordClouds.ts";

export const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";
export const WEIGHT_MODEL = "claude-haiku-5-5";

/** The key, or undefined on a copy of WaveCenter that has none. Server only. */
export const anthropicKey = (): string | undefined => process.env.ANTHROPIC_API_KEY || undefined;

/** One call to the Messages API, for every use of the model here. */
export function askAnthropic(key: string, body: Record<string, unknown>, signal: AbortSignal, fetchImpl: typeof fetch): Promise<Response> {
  return fetchImpl(ANTHROPIC_URL, {
    method: "POST",
    headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
}

export type WeightSuggestion = { ok: true; weights: number[] } | { ok: false; error: string };

export async function suggestWeights(words: readonly string[], fetchImpl: typeof fetch = fetch): Promise<WeightSuggestion> {
  const key = anthropicKey();
  if (!key) return { ok: false, error: "AI suggestions are not set up on this copy of WaveCenter yet (no AI key), so the weights were left as they were." };
  const q = siteWordCloudWeightPrompt(words);
  try {
    const res = await askAnthropic(key, { model: WEIGHT_MODEL, max_tokens: 1024, system: q.system, messages: [{ role: "user", content: q.user }] }, AbortSignal.timeout(30_000), fetchImpl);
    if (!res.ok) return { ok: false, error: `The AI service refused the request (status ${res.status}), so the weights were left as they were. Try again in a minute.` };
    const data = (await res.json()) as { content?: { type?: string; text?: string }[] };
    const text = (data.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("");
    const read = readSiteWordCloudWeights(text, words.length);
    return "problem" in read ? { ok: false, error: read.problem } : { ok: true, weights: read.weights };
  } catch {
    return { ok: false, error: "The AI service could not be reached, so the weights were left as they were. Try again in a minute." };
  }
}
