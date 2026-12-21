"use client";

/**
 * The Word cloud's Discovery section (WC-363): documents and web addresses are
 * mined for keywords, and the ticked ones join "Words and weights". Below them,
 * a web search for related words (WC-365, WordCloudWebSearch.tsx). Documents
 * are read here in the browser, web pages on the server. Nothing added here is
 * stored but the words, by the page's usual Save: the sources and suggestions
 * are gone when the panel closes.
 */
import { useId, useState } from "react";
import { readWordCloudAddresses } from "../../actions";
import {
  SITE_WORD_CLOUD_DISCOVERY_DEFAULT, SITE_WORD_CLOUD_DISCOVERY_SOURCES_MAX, SITE_WORD_CLOUD_WORDS_MAX,
  addSiteWordCloudKeywords, siteWordCloudAddress, siteWordCloudHasWord, siteWordCloudKeywordCount, siteWordCloudKeywords,
  type SiteWordCloudKeyword, type SiteWordCloudWord,
} from "../../../../../core/siteWordClouds.ts";
import { documentProblem, readDocumentText } from "../../../../lib/documentText.ts";
import WordCloudWebSearch from "./WordCloudWebSearch";

const MAX = SITE_WORD_CLOUD_DISCOVERY_SOURCES_MAX;

export default function WordCloudDiscovery({ words, disabled: parentDisabled, onAdd }: {
  words: readonly SiteWordCloudWord[];
  disabled: boolean;
  onAdd: (words: SiteWordCloudWord[]) => void;
}) {
  const id = useId();
  const [files, setFiles] = useState<File[]>([]);
  const [fileProblems, setFileProblems] = useState<string[]>([]);
  const [addresses, setAddresses] = useState<string[]>([]);
  const [typed, setTyped] = useState("");
  const [addressProblem, setAddressProblem] = useState<string | null>(null);
  const [howMany, setHowMany] = useState(String(SITE_WORD_CLOUD_DISCOVERY_DEFAULT));
  const [finding, setFinding] = useState(false);
  const [found, setFound] = useState<{ keywords: SiteWordCloudKeyword[]; unread: string[]; cut: string[]; read: number } | null>(null);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [addProblem, setAddProblem] = useState<string | null>(null);
  const disabled = parentDisabled || finding;

  function chooseFiles(chosen: File[]) {
    const next = [...files];
    const problems: string[] = [];
    for (const file of chosen) {
      const problem = documentProblem(file);
      if (problem) problems.push(`${file.name} ${problem}, so it was not added.`);
      else if (next.some((f) => f.name === file.name && f.size === file.size && f.lastModified === file.lastModified)) continue;
      else if (next.length >= MAX) problems.push(`${file.name} was not added: at most ${MAX} documents at a time.`);
      else next.push(file);
    }
    setFiles(next);
    setFileProblems(problems);
  }

  function addAddress() {
    if (!typed.trim()) return;
    const read = siteWordCloudAddress(typed);
    if ("problem" in read) return setAddressProblem(read.problem);
    if (!addresses.includes(read.url)) {
      if (addresses.length >= MAX) return setAddressProblem(`At most ${MAX} web addresses at a time. Remove one first.`);
      setAddresses([...addresses, read.url]);
    }
    setTyped("");
    setAddressProblem(null);
  }

  async function find() {
    setFinding(true);
    setFound(null);
    setTicked(new Set());
    setAddProblem(null);
    const texts: string[] = [];
    const unread: string[] = [];
    const cut: string[] = [];
    try {
      // One document at a time: ten large ones at once would be hard on the browser.
      for (const file of files) {
        const result = await readDocumentText(file);
        if ("text" in result) texts.push(result.text);
        else unread.push(`${file.name} ${result.problem}.`);
      }
      if (addresses.length) {
        const result = await readWordCloudAddresses(addresses).catch(() => ({ ok: false as const, error: "The server could not be reached, so no web address was read." }));
        if (!result.ok) unread.push(result.error);
        else for (const page of result.pages) {
          if ("text" in page) {
            texts.push(page.text);
            if (page.partial) cut.push(`${page.address} is very long, so only its first part was read.`);
          } else unread.push(`${page.address} ${page.problem}.`);
        }
      }
      setFound({ keywords: siteWordCloudKeywords(texts, siteWordCloudKeywordCount(howMany)), unread, cut, read: texts.length });
    } catch (err) {
      console.error("word cloud discovery failed:", err);
      setFound({ keywords: [], unread: [...unread, "Something went wrong while finding keywords. Try again."], cut, read: 0 });
    } finally {
      setFinding(false);
    }
  }

  function addTicked() {
    const result = addSiteWordCloudKeywords(words, (found?.keywords ?? []).map((k) => k.text).filter((t) => ticked.has(t)));
    if ("problem" in result) return setAddProblem(result.problem);
    setAddProblem(null);
    setTicked(new Set());
    onAdd(result.words);
  }

  const toAdd = (found?.keywords ?? []).filter((k) => ticked.has(k.text) && !siteWordCloudHasWord(words, k.text));

  return (
    <fieldset className="poll-answers word-cloud-words word-cloud-discovery">
      <legend>Discovery</legend>
      <p className="note">Find the most used words in your documents and web pages, and tick the ones to add to the cloud.</p>

      <label htmlFor={`${id}-files`}>Documents (PDF or Word, up to 10 MB each)</label>
      <input id={`${id}-files`} type="file" multiple accept=".pdf,.docx" disabled={disabled}
        onChange={(e) => { chooseFiles([...(e.target.files ?? [])]); e.target.value = ""; }} />
      {files.length > 0 && (
        <ul>
          {files.map((f, i) => (
            <li key={`${f.name}-${i}`}>
              {f.name}{" "}
              <button type="button" disabled={disabled} aria-label={`Remove ${f.name}`} onClick={() => setFiles(files.filter((x) => x !== f))}>Remove</button>
            </li>
          ))}
        </ul>
      )}
      {fileProblems.map((p) => <p key={p} className="error" role="alert">{p}</p>)}

      <label htmlFor={`${id}-address`}>Web address (one page)</label>
      <div className="poll-answer-row word-cloud-row">
        <input id={`${id}-address`} type="text" inputMode="url" placeholder="https://…" value={typed} disabled={disabled}
          onChange={(e) => setTyped(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addAddress(); } }} />
        <button type="button" disabled={disabled || !typed.trim()} onClick={addAddress}>Add address</button>
      </div>
      {addressProblem && <p className="error" role="alert">{addressProblem}</p>}
      {addresses.length > 0 && (
        <ul>
          {addresses.map((a) => (
            <li key={a}>
              {a}{" "}
              <button type="button" disabled={disabled} aria-label={`Remove ${a}`} onClick={() => setAddresses(addresses.filter((x) => x !== a))}>Remove</button>
            </li>
          ))}
        </ul>
      )}

      <label htmlFor={`${id}-how-many`}>How many keywords (1 to {SITE_WORD_CLOUD_WORDS_MAX})</label>
      <div className="poll-answer-row word-cloud-row">
        <input id={`${id}-how-many`} type="number" min={1} max={SITE_WORD_CLOUD_WORDS_MAX} step={1} value={howMany} disabled={disabled}
          onChange={(e) => setHowMany(e.target.value)} onBlur={() => setHowMany(String(siteWordCloudKeywordCount(howMany)))} />
        <button type="button" disabled={disabled || (!files.length && !addresses.length)} onClick={find}>
          {finding ? "Reading…" : "Find keywords"}
        </button>
      </div>
      {!files.length && !addresses.length && <p className="note">Add a document or a web address first.</p>}

      {found && (
        <div aria-live="polite">
          {found.unread.map((p) => <p key={p} className="error" role="alert">{p}</p>)}
          {found.cut.map((p) => <p key={p} className="note">{p}</p>)}
          {found.keywords.length === 0 ? (
            <p className="note">
              {found.read === 0
                ? "No keywords: none of the sources could be read."
                : "No keywords: what was read holds only common words and numbers."}
            </p>
          ) : (
            <>
              <ol>
                {found.keywords.map((k) => {
                  const there = siteWordCloudHasWord(words, k.text);
                  return (
                    <li key={k.text}>
                      <label>
                        <input type="checkbox" disabled={disabled || there} checked={!there && ticked.has(k.text)}
                          onChange={(e) => {
                            const next = new Set(ticked);
                            if (e.target.checked) next.add(k.text);
                            else next.delete(k.text);
                            setTicked(next);
                            setAddProblem(null);
                          }} />{" "}
                        {k.text} <span className="note">(used {k.count === 1 ? "once" : `${k.count} times`}{there ? "; already in the cloud" : ""})</span>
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

      <WordCloudWebSearch words={words} howMany={howMany} disabled={parentDisabled} onAdd={onAdd} />
    </fieldset>
  );
}
