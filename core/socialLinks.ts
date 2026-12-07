/**
 * A member's social media links (WC-326, "Add social media settings to the
 * user profile"). A member lists their sites on `/profile`; Dane's choices on
 * the ticket: a fixed list of sites plus "Other website" (1A), and each link
 * has its own show/hide switch (2B).
 *
 * Privacy first: a new link starts hidden. Another member sees a link only
 * when BOTH the member's profile is Public (the rule `member_profile()` uses
 * for name and bio) AND that link's switch is on. The database's
 * `member_profile()` is the real gate; core only checks and tidies what the
 * member asks to save.
 *
 * Like the profile (core/profiles.ts), the list is reached through a store a
 * client supplies, and every change names its tool. The whole list is saved
 * in one step, so a save is all or nothing.
 */
import { CoreError, requireTool } from './tool.ts';

/**
 * The sites a member picks from. The migration's check lists the same ids; a
 * test keeps the two in step.
 */
export const SOCIAL_SITES = [
  { id: 'x', label: 'X' },
  { id: 'instagram', label: 'Instagram' },
  { id: 'facebook', label: 'Facebook' },
  { id: 'linkedin', label: 'LinkedIn' },
  { id: 'youtube', label: 'YouTube' },
  { id: 'tiktok', label: 'TikTok' },
  { id: 'github', label: 'GitHub' },
  { id: 'mastodon', label: 'Mastodon' },
  { id: 'bluesky', label: 'Bluesky' },
  { id: 'threads', label: 'Threads' },
  { id: 'other', label: 'Other website' },
] as const;
export type SocialSiteId = (typeof SOCIAL_SITES)[number]['id'];

/** The most links one member holds, and the longest address. The migration checks the same. */
export const SOCIAL_LINKS_MAX = 20;
export const SOCIAL_URL_MAX = 300;

/** One saved link, in core's own names. */
export interface SocialLink {
  site: SocialSiteId;
  /** A web address starting `https://`. */
  url: string;
  /** Whether other members may see it (also needs a Public profile). Starts off. */
  shown: boolean;
}

/** What the member asks to save for one link. */
export interface SocialLinkInput {
  site: string;
  url: string;
  shown: boolean;
}

/** What core needs from storage for the signed-in member's own links. */
export interface SocialLinkStore {
  /** The member's links, in the order they chose. */
  list(): Promise<SocialLink[]>;
  /** Replace the whole list in one step, naming the tool. Returns what is now stored. */
  replace(links: SocialLink[], tool: string): Promise<SocialLink[]>;
}

/** The label of a site, for a screen. An id this code does not know reads as "Other website". */
export function siteLabel(site: string): string {
  return SOCIAL_SITES.find((s) => s.id === site)?.label ?? 'Other website';
}

/**
 * Checks one address and returns it tidied, or throws a message a person can
 * read. It must be a real `https://` address with a host, no spaces and no
 * sign-in details in front of the host.
 */
export function checkSocialUrl(value: unknown): string {
  if (typeof value !== 'string') throw new CoreError('A social media address must be text.');
  const text = value.trim();
  if (!text) throw new CoreError('A social media link needs an address. Fill it in, or remove the link.');
  if (!/^https:\/\//i.test(text)) {
    throw new CoreError(`"${text}" is not a usable address: it must start with https://`);
  }
  if ([...text].length > SOCIAL_URL_MAX) {
    throw new CoreError(`An address can be at most ${SOCIAL_URL_MAX} characters; this one has ${[...text].length}.`);
  }
  let parsed: URL;
  try {
    parsed = new URL(text);
  } catch {
    throw new CoreError(`"${text}" is not a usable web address.`);
  }
  if (/\s/.test(text) || parsed.protocol !== 'https:' || !parsed.hostname.includes('.') || parsed.username || parsed.password) {
    throw new CoreError(`"${text}" is not a usable web address. Use the full link, like https://example.com/you`);
  }
  // The scheme is case-blind to read but the database's check is not: store it lowercase.
  return 'https://' + text.slice(8);
}

/** Checks and tidies the list the member asked to save, or throws a message a person can read. */
export function checkSocialLinks(inputs: SocialLinkInput[]): SocialLink[] {
  if (!Array.isArray(inputs)) throw new CoreError('The social media links must be a list.');
  if (inputs.length > SOCIAL_LINKS_MAX) {
    throw new CoreError(`You can have at most ${SOCIAL_LINKS_MAX} social media links; this list has ${inputs.length}.`);
  }
  return inputs.map((input) => {
    if (!input || typeof input !== 'object') throw new CoreError('Each social media link must have a site and an address.');
    if (!SOCIAL_SITES.some((s) => s.id === input.site)) {
      throw new CoreError(`"${String(input.site)}" is not one of the sites on the list. Pick one, or choose Other website.`);
    }
    return { site: input.site as SocialSiteId, url: checkSocialUrl(input.url), shown: input.shown === true };
  });
}

/** The member's links, or none if they have not added any. */
export async function loadSocialLinks(store: SocialLinkStore): Promise<SocialLink[]> {
  return store.list();
}

/**
 * Save the member's whole list on behalf of `tool`. Throws if what comes back
 * is not what was asked for, so a failed save is never reported as saved.
 */
export async function saveSocialLinks(store: SocialLinkStore, inputs: SocialLinkInput[], tool: string): Promise<SocialLink[]> {
  const named = requireTool(tool);
  const links = checkSocialLinks(inputs);
  const saved = await store.replace(links, named);
  if (
    !Array.isArray(saved) ||
    saved.length !== links.length ||
    saved.some((s, i) => s.site !== links[i].site || s.url !== links[i].url || s.shown !== links[i].shown)
  ) {
    throw new CoreError('Your social media links did not save. Nothing changed; try again.');
  }
  return saved;
}

/** One link as another member sees it: no switch, because only shown links come through. */
export interface SocialLinkShown {
  site: string;
  label: string;
  url: string;
}

/**
 * What another member's profile page shows of the links, from what the
 * database's `member_profile()` let through (only a Public profile's shown
 * links). Anything that is not a clean `https://` address is dropped here as
 * well, so a link can never become something a browser would run.
 */
export function shownSocialLinks(reply: unknown): SocialLinkShown[] {
  if (!Array.isArray(reply)) return [];
  const shown: SocialLinkShown[] = [];
  for (const item of reply) {
    if (!item || typeof item !== 'object') continue;
    const { site, url } = item as Record<string, unknown>;
    if (typeof site !== 'string' || typeof url !== 'string') continue;
    try {
      shown.push({ site, label: siteLabel(site), url: checkSocialUrl(url) });
    } catch {
      continue;
    }
  }
  return shown;
}
