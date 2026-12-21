"use client";

/**
 * The second tool of the Word cloud's Discovery (WC-365): tick some of the
 * cloud's words, search the web for related ones, and add the ticked
 * suggestions. The ticks and suggestions are gone when the panel closes.
 */
import { useEffect, useRef, useState } from "react";
import { searchWordCloudRelated } from "../../actions";
import {
  addSiteWordCloudKeywords, siteWordCloudHasWord, siteWordCloudKeywordCount, siteWordCloudNewRelated,
  type SiteWordCloudWord,
} from "../../../../../core/siteWordClouds.ts";

export default function WordCloudWebSearch({ words, howMany, disabled: parentDisabled, onAdd }: {
  words: readonly SiteWordCloudWord[];
  /** What is typed in Discovery's "How many keywords" box. */
  howMany: string;
  disabled: boolean;
  onAdd: (words: SiteWordCloudWord[]) => void;
}) {
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [searching, setSearching] = useState(false);
  const [found, setFound] = useState<{ terms: string[]; any: boolean } | null>(null);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [searchProblem, setSearchProblem] = useState<string | null>(null);
  const [addProblem, setAddProblem] = useState<string | null>(null);
  const disabled = parentDisabled || searching;
  // The words as they are when the answer lands, which may not be as they were when asked.
  const latest = useRef(words);
  useEffect(() => { latest.current = words; }, [words]);

  const listed = words.filter((w) => w.text.trim());
  const chosen = listed.filter((w) => picked.has(w.id));
  const toAdd = (found?.terms ?? []).filter((t) => ticked.has(t) && !siteWordCloudHasWord(words, t));

  function toggle(set: ReadonlySet<string>, key: string, on: boolean) {
    const next = new Set(set);
    if (on) next.add(key);
    else next.delete(key);
    return next;
  }

  async function search() {
    setSearching(true);
    setFound(null);
    setTicked(new Set());
    setSearchProblem(null);
    setAddProblem(null);
    const n = siteWordCloudKeywordCount(howMany);
    try {
      const result = await searchWordCloudRelated(chosen.map((w) => w.text), n);
      if (!result.ok) return setSearchProblem(result.error);
      setFound({ terms: siteWordCloudNewRelated(result.terms, latest.current, n), any: result.terms.length > 0 });
    } catch {
      setSearchProblem("The server could not be reached, so nothing was searched. Nothing was changed.");
    } finally {
      setSearching(false);
    }
  }

  function addTicked() {
    const result = addSiteWordCloudKeywords(words, toAdd);
    if ("problem" in result) return setAddProblem(result.problem);
    setAddProblem(null);
    setTicked(new Set());
    onAdd(result.words);
  }

  return (
    <>
      <p><strong>Search the web for related words</strong></p>
      {listed.length === 0 ? (
        <p className="note">Add some words to the cloud first.</p>
      ) : (
        <>
          <p className="note">
            Tick the words to search with. You get up to {siteWordCloudKeywordCount(howMany)} related ones (the number in &ldquo;How many keywords&rdquo;). Each search costs a little money.
          </p>
          <button type="button" disabled={disabled || chosen.length === listed.length} onClick={() => setPicked(new Set(listed.map((w) => w.id)))}>Select all</button>{" "}
          <button type="button" disabled={disabled || !chosen.length} onClick={() => setPicked(new Set())}>Clear all</button>
          <ul>
            {listed.map((w) => (
              <li key={w.id}>
                <label>
                  <input type="checkbox" disabled={disabled} checked={picked.has(w.id)} onChange={(e) => setPicked(toggle(picked, w.id, e.target.checked))} />{" "}
                  {w.text}
                </label>
              </li>
            ))}
          </ul>
        </>
      )}
      <button type="button" disabled={disabled || !chosen.length} onClick={search}>{searching ? "Searching the web…" : "Search the web"}</button>
      {searchProblem && <p className="error" role="alert">{searchProblem}</p>}

      {found && (
        <div aria-live="polite">
          {found.terms.length === 0 ? (
            <p className="note">
              {found.any
                ? "Nothing new: every word the search found is already in the cloud."
                : "Nothing found: the search turned up no related words. Try ticking different ones."}
            </p>
          ) : (
            <>
              <p className="note">Related words from the web, most related first:</p>
              <ol>
                {found.terms.map((t) => {
                  const there = siteWordCloudHasWord(words, t);
                  return (
                    <li key={t}>
                      <label>
                        <input type="checkbox" disabled={disabled || there} checked={!there && ticked.has(t)}
                          onChange={(e) => { setTicked(toggle(ticked, t, e.target.checked)); setAddProblem(null); }} />{" "}
                        {t}{there && <span className="note"> (already in the cloud)</span>}
                      </label>
                    </li>
                  );
                })}
              </ol>
              <button type="button" disabled={disabled || !toAdd.length} onClick={addTicked}>Add ticked words</button>
              {addProblem && <p className="error" role="alert">{addProblem}</p>}
            </>
          )}
        </div>
      )}
    </>
  );
}
