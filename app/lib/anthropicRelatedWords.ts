/**
 * Asks Anthropic's model to search the web for words related to some of a
 * Word cloud's words (WC-365), with Anthropic's own web search tool
 * (https://platform.claude.com/docs/en/agents-and-tools/tool-use/web-search-tool),
 * over the same plain HTTPS call and key as the weight suggestions.
 *
 * Server only. Each ask is billed: at most SEARCHES_MAX searches, plus the
 * text the model reads. A failed search still answers HTTP 200, with the error
 * inside the result block, so an answer is used only when at least one search
 * really ran. Every failure is said in plain words.
 */
import { readSiteWordCloudRelated, siteWordCloudRelatedPrompt } from "../../core/siteWordClouds.ts";
import { WEIGHT_MODEL, anthropicKey, askAnthropic } from "./anthropicWeights.ts";

export const SEARCHES_MAX = 3;
/** The whole ask, searches and continuations together. */
export const SEARCH_TIMEOUT_MS = 90_000;
/** How often a paused search is carried on. */
const CONTINUATIONS_MAX = 3;

export type RelatedWords = { ok: true; terms: string[] } | { ok: false; error: string };

type Block = { type?: string; text?: string; content?: unknown };
type Reply = { content?: Block[]; stop_reason?: string };

const failed = (why: string): RelatedWords => ({ ok: false, error: `${why} Nothing was changed.` });

export async function searchRelatedWords(words: readonly string[], n: number, fetchImpl: typeof fetch = fetch, timeoutMs = SEARCH_TIMEOUT_MS): Promise<RelatedWords> {
  const key = anthropicKey();
  if (!key) return failed("Web search is not set up on this copy of WaveCenter yet (no AI key).");
  // Asked for a few more than wanted: some may be words the cloud already has.
  const q = siteWordCloudRelatedPrompt(words, n + 10);
  const signal = AbortSignal.timeout(timeoutMs);
  const messages: { role: "user" | "assistant"; content: unknown }[] = [{ role: "user", content: q.user }];
  const blocks: Block[] = [];
  try {
    for (let turn = 0; ; turn++) {
      const res = await askAnthropic(key, {
        model: WEIGHT_MODEL,
        max_tokens: 4096,
        system: q.system,
        messages,
        tools: [{ type: "web_search_20250305", name: "web_search", max_uses: SEARCHES_MAX }],
      }, signal, fetchImpl);
      if (!res.ok) {
        const said = await res.text().catch(() => "");
        if (/web.?search/i.test(said) && /not enabled|disabled/i.test(said)) return failed("Web search is switched off for the AI account, so an administrator has to turn it on in Anthropic's Console.");
        return failed(`The AI service refused the search (status ${res.status}). Try again in a minute.`);
      }
      const data = (await res.json()) as Reply;
      blocks.push(...(data.content ?? []));
      if (data.stop_reason !== "pause_turn") break;
      if (turn >= CONTINUATIONS_MAX) return failed("The web search did not finish. Try again with fewer words.");
      // The paused answer goes back as it was, and the model carries on.
      messages.push({ role: "assistant", content: data.content });
    }
  } catch {
    return failed(signal.aborted ? "The web search took too long. Try again with fewer words." : "The AI service could not be reached. Try again in a minute.");
  }
  // A result that worked holds a list; one that failed holds an error object.
  const results = blocks.filter((b) => b.type === "web_search_tool_result");
  if (!results.some((b) => Array.isArray(b.content))) return failed("The web search did not work, so no words were suggested. Try again in a minute.");
  // The answer is what the model wrote after its last search, not what it said before searching.
  const text = blocks.slice(blocks.lastIndexOf(results[results.length - 1]) + 1).filter((b) => b.type === "text").map((b) => b.text ?? "").join("");
  const read = readSiteWordCloudRelated(text);
  return "problem" in read ? failed(read.problem) : { ok: true, terms: read.terms };
}
