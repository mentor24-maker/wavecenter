"use client";

/**
 * The Word cloud's fields in the module panel (WC-348): font and look, then
 * the words with their weights, added, removed, reordered or pasted in bulk,
 * and Discovery, which suggests words from documents and web pages (WC-363).
 * The limits and the paste rules are core's (core/siteWordClouds.ts).
 *
 * WC-370: the panel is a tab menu, Keywords, Discovery, Settings and Style.
 * Every tab stays mounted and the others are hidden, so typed text, a running
 * AI request and Discovery results survive a switch.
 */
import { useId, useState, type KeyboardEvent, type ReactNode } from "react";
import { suggestWordCloudWeights } from "../../actions";
import WordCloudDiscovery from "./WordCloudDiscovery";
import {
  SITE_WORD_CLOUD_ARRANGEMENTS, SITE_WORD_CLOUD_COLORS_MAX, SITE_WORD_CLOUD_FONTS, SITE_WORD_CLOUD_ROTATIONS, SITE_WORD_CLOUD_SPACINGS,
  SITE_WORD_CLOUD_WEIGHT_MAX, SITE_WORD_CLOUD_WEIGHT_MIN, SITE_WORD_CLOUD_WEIGHT_PLAIN, SITE_WORD_CLOUD_WORDS_MAX, SITE_WORD_CLOUD_WORD_MAX,
  newSiteWordCloudWordId, parseSiteWordCloudWords, siteWordCloudFontWeight,
  type SiteWordCloudSettings, type SiteWordCloudWord,
} from "../../../../../core/siteWordClouds.ts";

const TABS = [
  { key: "keywords", label: "Keywords" },
  { key: "discovery", label: "Discovery" },
  { key: "settings", label: "Settings" },
  { key: "style", label: "Style" },
] as const;
type TabKey = (typeof TABS)[number]["key"];

export default function WordCloudFields({ settings: s, disabled: parentDisabled, onChange, onWeightsSuggested, holdSave, styleGroup }: {
  settings: SiteWordCloudSettings;
  /** The shared Style group (background, border, padding, margins), shown at the bottom of the Style tab. */
  styleGroup: ReactNode;
  disabled: boolean;
  onChange: (change: Partial<SiteWordCloudSettings>) => void;
  /** Holds saving while the AI is asked (WC-364); returns how to let go. */
  holdSave: () => () => void;
  /** The AI's weights for the words asked about; the editor applies them to the page as it is when they land (core withSiteWordCloudWeights). */
  onWeightsSuggested: (asked: readonly { id: string; text: string }[], weights: readonly number[]) => void;
}) {
  const id = useId();
  const [tab, setTab] = useState<TabKey>("keywords");
  const [pasted, setPasted] = useState("");
  const [pasteProblem, setPasteProblem] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [aiProblem, setAiProblem] = useState<string | null>(null);
  const [aiDone, setAiDone] = useState(false);
  // While the AI is answering, every field is locked so no edit can be overwritten when the answer lands.
  const disabled = parentDisabled || asking;
  const font = SITE_WORD_CLOUD_FONTS.find((f) => f.name === s.font) ?? SITE_WORD_CLOUD_FONTS[0];

  const choose = <K extends "rotation" | "spacing" | "arrangement">(key: K, label: string, options: readonly { key: string; label: string }[]) => (
    <>
      <label htmlFor={`${id}-${key}`}>{label}</label>
      <select id={`${id}-${key}`} value={s[key]} disabled={disabled} onChange={(e) => onChange({ [key]: e.target.value })}>
        {options.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
      </select>
    </>
  );
  const change = (word: SiteWordCloudWord) => onChange({ words: s.words.map((w) => (w.id === word.id ? word : w)) });
  const move = (i: number, by: -1 | 1) => {
    const words = [...s.words];
    [words[i], words[i + by]] = [words[i + by], words[i]];
    onChange({ words });
  };

  async function suggest() {
    setAsking(true);
    setAiProblem(null);
    setAiDone(false);
    const release = holdSave();
    try {
      const asked = s.words;
      const result = await suggestWordCloudWeights(asked.map((w) => w.text));
      if (!result.ok) return setAiProblem(result.error);
      // Applied to the page as it is now, only to words still as asked.
      onWeightsSuggested(asked.map((w) => ({ id: w.id, text: w.text })), result.weights);
      setAiDone(true);
    } catch {
      setAiProblem("The AI could not be reached, so the weights were left as they were. Try again in a moment.");
    } finally {
      setAsking(false);
      release();
    }
  }

  function addPasted(replace: boolean) {
    const read = parseSiteWordCloudWords(pasted);
    if ("problem" in read) return setPasteProblem(`${read.problem} No words were added.`);
    const words = replace ? [] : [...s.words];
    if (words.length + read.words.length > SITE_WORD_CLOUD_WORDS_MAX) {
      return setPasteProblem(`That would make ${words.length + read.words.length} words, and a cloud holds at most ${SITE_WORD_CLOUD_WORDS_MAX}. No words were added.`);
    }
    for (const w of read.words) words.push({ id: newSiteWordCloudWordId(words), ...w });
    onChange({ words });
    setPasted("");
    setPasteProblem(null);
  }

  function onTabKey(e: KeyboardEvent<HTMLButtonElement>, i: number) {
    const to = e.key === "ArrowRight" ? (i + 1) % TABS.length : e.key === "ArrowLeft" ? (i + TABS.length - 1) % TABS.length
      : e.key === "Home" ? 0 : e.key === "End" ? TABS.length - 1 : -1;
    if (to < 0) return;
    e.preventDefault();
    setTab(TABS[to].key);
    document.getElementById(`${id}-tab-${TABS[to].key}`)?.focus();
  }

  return (
    <>
      <div className="word-cloud-tabs" role="tablist" aria-label="Word cloud sections">
        {TABS.map((t, i) => (
          <button key={t.key} type="button" role="tab" id={`${id}-tab-${t.key}`} aria-selected={tab === t.key} aria-controls={`${id}-panel-${t.key}`}
            tabIndex={tab === t.key ? 0 : -1} className={tab === t.key ? "word-cloud-tab active" : "word-cloud-tab"}
            onClick={() => setTab(t.key)} onKeyDown={(e) => onTabKey(e, i)}>{t.label}</button>
        ))}
      </div>

      <div role="tabpanel" id={`${id}-panel-style`} aria-labelledby={`${id}-tab-style`} hidden={tab !== "style"}>
      <div className="section-fields module-fields">
        <label htmlFor={`${id}-font`}>Font</label>
        <select id={`${id}-font`} value={s.font} disabled={disabled}
          onChange={(e) => onChange({ font: e.target.value, fontWeight: siteWordCloudFontWeight(e.target.value, s.fontWeight) })}>
          {SITE_WORD_CLOUD_FONTS.map((f) => <option key={f.name} value={f.name}>{f.name}</option>)}
        </select>
        <label htmlFor={`${id}-weight`}>Thickness</label>
        <select id={`${id}-weight`} value={s.fontWeight} disabled={disabled || font.weights.length < 2} onChange={(e) => onChange({ fontWeight: Number(e.target.value) })}>
          {font.weights.map((w) => <option key={w} value={w}>{w}{w === 400 ? " (normal)" : w === 700 ? " (bold)" : ""}</option>)}
        </select>
        <span>Word colours</span>
        <span>
          {s.colors.map((c, i) => (
            <input key={i} type="color" value={c} disabled={disabled} aria-label={`Word colour ${i + 1}`}
              onChange={(e) => onChange({ colors: s.colors.map((x, j) => (j === i ? e.target.value.toLowerCase() : x)) })} />
          ))}{" "}
          <button type="button" disabled={disabled || s.colors.length >= SITE_WORD_CLOUD_COLORS_MAX} onClick={() => onChange({ colors: [...s.colors, "#18324a"] })}>Add colour</button>{" "}
          <button type="button" disabled={disabled || s.colors.length <= 1} onClick={() => onChange({ colors: s.colors.slice(0, -1) })}>Remove colour</button>
        </span>
      </div>
      {styleGroup}
      </div>

      <div role="tabpanel" id={`${id}-panel-settings`} aria-labelledby={`${id}-tab-settings`} hidden={tab !== "settings"}>
      <div className="section-fields module-fields">
        {choose("rotation", "Turned words", SITE_WORD_CLOUD_ROTATIONS)}
        {choose("spacing", "Spacing", SITE_WORD_CLOUD_SPACINGS)}
        {choose("arrangement", "Arrangement", SITE_WORD_CLOUD_ARRANGEMENTS)}
      </div>
      </div>

      <div role="tabpanel" id={`${id}-panel-keywords`} aria-labelledby={`${id}-tab-keywords`} hidden={tab !== "keywords"}>
      <fieldset className="poll-answers word-cloud-words">
        <legend>Words and weights</legend>
        {s.words.length === 0 && <p className="note">No words yet. Add one, or paste a list below.</p>}
        {s.words.map((w, i) => (
          <div key={w.id} className="poll-answer-row word-cloud-row">
            <input type="text" maxLength={SITE_WORD_CLOUD_WORD_MAX} value={w.text} disabled={disabled} aria-label={`Word ${i + 1}`}
              onChange={(e) => change({ ...w, text: e.target.value })} />
            {/* 0 stands for an emptied box; saving refuses it in words. */}
            <input type="number" min={SITE_WORD_CLOUD_WEIGHT_MIN} max={SITE_WORD_CLOUD_WEIGHT_MAX} step={1} value={w.weight || ""} disabled={disabled}
              aria-label={`Weight of word ${i + 1}`} onChange={(e) => change({ ...w, weight: Number(e.target.value) })} />
            <button type="button" disabled={disabled || i === 0} onClick={() => move(i, -1)} aria-label={`Move word ${i + 1} up`}>↑</button>
            <button type="button" disabled={disabled || i === s.words.length - 1} onClick={() => move(i, 1)} aria-label={`Move word ${i + 1} down`}>↓</button>
            <button type="button" disabled={disabled} onClick={() => onChange({ words: s.words.filter((x) => x.id !== w.id) })} aria-label={`Remove word ${i + 1}`}>Remove</button>
          </div>
        ))}
        <button type="button" disabled={disabled || s.words.length >= SITE_WORD_CLOUD_WORDS_MAX}
          onClick={() => onChange({ words: [...s.words, { id: newSiteWordCloudWordId(s.words), text: "", weight: SITE_WORD_CLOUD_WEIGHT_PLAIN }] })}>Add word</button>
        <button type="button" disabled={disabled || s.words.length === 0 || s.words.some((w) => !w.text.trim())} onClick={suggest}>
          {asking ? "Asking the AI…" : "Suggest weights with AI"}
        </button>
        {aiDone && <p className="note" role="status">The AI filled in the weights. Change any you like, then Save.</p>}
        {aiProblem && <p className="error" role="alert">{aiProblem}</p>}
        <p className="note">A weight runs from {SITE_WORD_CLOUD_WEIGHT_MIN} (smallest) to {SITE_WORD_CLOUD_WEIGHT_MAX} (largest). Up to {SITE_WORD_CLOUD_WORDS_MAX} words.</p>

        <label htmlFor={`${id}-paste`}>Paste many words, one per line (add a comma and a weight if you like: Ideas, 7)</label>
        <textarea id={`${id}-paste`} rows={4} value={pasted} disabled={disabled} onChange={(e) => setPasted(e.target.value)} />
        <button type="button" disabled={disabled || !pasted.trim()} onClick={() => addPasted(false)}>Add these words</button>{" "}
        <button type="button" disabled={disabled || !pasted.trim()} onClick={() => addPasted(true)}>Replace all with these</button>
        {pasteProblem && <p className="error" role="alert">{pasteProblem}</p>}
      </fieldset>
      </div>

      <div role="tabpanel" id={`${id}-panel-discovery`} aria-labelledby={`${id}-tab-discovery`} hidden={tab !== "discovery"}>
        <WordCloudDiscovery words={s.words} disabled={disabled} onAdd={(words) => onChange({ words })} />
      </div>
    </>
  );
}
