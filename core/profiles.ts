/**
 * A member's own profile: a display name, an avatar, a short bio and who may
 * see them. The first slice of "privacy and security first"
 * (https://wavecenter.com/privacy-and-security-first/; Dane chose this slice
 * on 2026-10-27). As the article promises, a profile starts completely
 * anonymous: no name, a built-in avatar, and visibility `anonymous`. A member
 * reveals more only when they choose to.
 *
 * Masks, Filters and vendor access are later work. Another member sees a
 * profile on its own page, `/members/<id>` (WC-238), only as `visibility`
 * allows: `shownProfile` below, behind the database's `member_profile()`.
 *
 * Like the AI agents switch (core/agents.ts), the profile is reached through
 * a store a client supplies, and every change names its tool.
 */
import { shownSocialLinks, type SocialLinkShown } from './socialLinks.ts';
import { CoreError, requireTool } from './tool.ts';

/**
 * Who may see a profile:
 * - `anonymous`: nobody sees anything but the avatar. Where every profile starts.
 * - `private`: only the member.
 * - `public`: other signed-in members see the display name and bio.
 */
export const PROFILE_VISIBILITIES = ['anonymous', 'private', 'public'] as const;
export type ProfileVisibility = (typeof PROFILE_VISIBILITIES)[number];

/**
 * The built-in avatars a member picks from ("users are identified by an
 * avatar"). No photo uploads in this version. The migration's check lists
 * the same ids; a test keeps the two in step.
 */
export const AVATARS = [
  { id: 'wave', label: 'Wave', symbol: '🌊' },
  { id: 'sun', label: 'Sun', symbol: '☀️' },
  { id: 'moon', label: 'Moon', symbol: '🌙' },
  { id: 'star', label: 'Star', symbol: '⭐' },
  { id: 'leaf', label: 'Leaf', symbol: '🌿' },
  { id: 'mountain', label: 'Mountain', symbol: '⛰️' },
  { id: 'flame', label: 'Flame', symbol: '🔥' },
  { id: 'shell', label: 'Shell', symbol: '🐚' },
] as const;
export type AvatarId = (typeof AVATARS)[number]['id'];

/** The longest display name and bio a profile holds. The migration checks the same. */
export const DISPLAY_NAME_MAX = 50;
export const BIO_MAX = 280;

/** One member's profile row, in core's own names. */
export interface MemberProfile {
  /** Null means none: the member is shown by their avatar alone. */
  displayName: string | null;
  avatar: AvatarId;
  bio: string | null;
  visibility: ProfileVisibility;
  /** The tool that last changed this record. */
  tool: string;
}

/** What the member asks to save. Blank text means none. */
export interface ProfileInput {
  displayName: string | null;
  avatar: string;
  bio: string | null;
  visibility: string;
}

/** What core needs from storage for the signed-in member's own profile. */
export interface MemberProfileStore {
  /** The member's profile, or null if they have never saved one. */
  get(): Promise<MemberProfile | null>;
  /** Save the member's profile, making the row if needed. Returns what was saved. */
  save(profile: MemberProfile): Promise<MemberProfile | null>;
}

/**
 * Did this save change the profile? Saving it with nothing different is not
 * an action, so it records no engagement and earns nothing. The tool that
 * saved is a stamp, not a change. The member_profiles trigger mirrors this;
 * a first save always counts.
 */
export function profileChanged(before: MemberProfile | null, after: MemberProfile): boolean {
  if (!before) return true;
  return (
    before.displayName !== after.displayName ||
    before.avatar !== after.avatar ||
    before.bio !== after.bio ||
    before.visibility !== after.visibility
  );
}

/** What a member who has never saved a profile has: completely anonymous. */
export const DEFAULT_MEMBER_PROFILE: MemberProfile = {
  displayName: null,
  avatar: 'wave',
  bio: null,
  visibility: 'anonymous',
  tool: 'wavecenter',
};

/** The member's profile, or the anonymous default if they have never saved one. */
export async function loadProfile(store: MemberProfileStore): Promise<MemberProfile> {
  return (await store.get()) ?? DEFAULT_MEMBER_PROFILE;
}

function optionalText(value: unknown, what: string, max: number): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') throw new CoreError(`Your ${what} must be text.`);
  const text = value.trim();
  if (!text) return null;
  if ([...text].length > max) throw new CoreError(`Your ${what} can be at most ${max} characters; this one has ${[...text].length}.`);
  return text;
}

/** Checks and tidies what the member asked to save, or throws a message a person can read. */
export function checkProfile(input: ProfileInput, tool: string): MemberProfile {
  const named = requireTool(tool);
  if (!AVATARS.some((a) => a.id === input.avatar)) {
    throw new CoreError(`"${String(input.avatar)}" is not one of WaveCenter's avatars. Pick one from the list.`);
  }
  if (!PROFILE_VISIBILITIES.includes(input.visibility as ProfileVisibility)) {
    throw new CoreError(`"${String(input.visibility)}" is not a visibility choice. Pick Anonymous, Private or Public.`);
  }
  return {
    displayName: optionalText(input.displayName, 'display name', DISPLAY_NAME_MAX),
    avatar: input.avatar as AvatarId,
    bio: optionalText(input.bio, 'bio', BIO_MAX),
    visibility: input.visibility as ProfileVisibility,
    tool: named,
  };
}

/**
 * Save the member's profile on behalf of `tool`. Throws if what comes back
 * is not what was asked for, so a failed save is never reported as saved.
 */
export async function saveProfile(store: MemberProfileStore, input: ProfileInput, tool: string): Promise<MemberProfile> {
  const profile = checkProfile(input, tool);
  const saved = await store.save(profile);
  if (
    !saved ||
    saved.displayName !== profile.displayName ||
    saved.avatar !== profile.avatar ||
    saved.bio !== profile.bio ||
    saved.visibility !== profile.visibility
  ) {
    throw new CoreError('Your profile did not save. Nothing changed; try again.');
  }
  return saved;
}

/** What a card crediting a member (an Evolution card on Home) may show of them. */
export interface CreditShown {
  /** The avatar's symbol, e.g. "🌊"; null when the member may not be shown at all. */
  avatar: string | null;
  /** The avatar's name, for a screen reader, e.g. "Wave"; null with no avatar. */
  avatarLabel: string | null;
  /** The display name, or null when it may not be shown or there is none. */
  name: string | null;
  /** Whether the credit links to the member's profile. */
  profileLink: boolean;
}

/**
 * What another member may see of `creator` where their work is credited.
 *
 * PLACEHOLDER for the permissions settings that are not built yet (Dane,
 * 2026-11-01: "put a placeholder in this setup to adjust visibility for those
 * TBD permissions settings"). When they come, they plug in here, using
 * `_viewer` (who is looking), and every card follows. Until then it follows
 * the visibility the creator chose on their profile: `public` shows the
 * avatar and name; `anonymous` shows the avatar alone; `private` shows
 * neither, the same as the Members page (Dane, 2026-11-02: "A"). Never the
 * bio. An avatar this code does not know shows as the neutral 👤.
 * `profileLink` is true only where a name shows (a Public profile with a
 * name): that name may link to the member's profile page (WC-238). A screen
 * links it only when it also has the member's id, which the database sends
 * for exactly those members.
 *
 * On Evolution cards this runs on a visibility the app infers from which
 * fields `evolution_credits()` left empty; that SQL function is the real
 * gate. When the permissions settings plug in here, change it to match.
 */
export function cardCredit(
  creator: Pick<MemberProfile, 'displayName' | 'avatar' | 'visibility'>,
  _viewer: { memberId: string } | null = null,
): CreditShown {
  if (creator.visibility === 'private') return { avatar: null, avatarLabel: null, name: null, profileLink: false };
  const avatar = AVATARS.find((a) => a.id === creator.avatar) ?? { symbol: '👤', label: 'Member' };
  const name = creator.visibility === 'public' ? creator.displayName?.trim() || null : null;
  return { avatar: avatar.symbol, avatarLabel: avatar.label, name, profileLink: name !== null };
}

/** A member's id as the database writes it (a UUID). Anything else names nobody. */
export function isMemberId(text: unknown): text is string {
  return typeof text === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(text);
}

/** One member's profile as the database's `member_profile()` gives it: null for Private or nobody. */
export interface ProfileReply {
  avatar: string | null;
  displayName: string | null;
  bio: string | null;
  /** The links the member shows (WC-326), as the database sent them; only a Public profile sends any. */
  socialLinks?: unknown;
}

/** What another member's profile page shows of them. */
export interface ProfileShown {
  /** The avatar's symbol, e.g. "🌊". */
  avatar: string;
  /** The avatar's name, for a screen reader. */
  avatarLabel: string;
  /** The Public name, or null: the page then says "Anonymous member". */
  name: string | null;
  /** The Public bio, or null when there is none or it may not be shown. */
  bio: string | null;
  /** The social media links the member shows; empty when none, or the profile is not Public. */
  socialLinks: SocialLinkShown[];
}

/**
 * What a member's profile page (WC-238) shows another member, from what the
 * database's `member_profile()` let through. That function is the real gate:
 * it sends nothing at all for a Private profile or an unknown id, the avatar
 * alone for an Anonymous one, and the name and bio only for a Public one.
 * Null here means there is nothing to show. The visibility is read back from
 * what came through (a name means Public) and run through `cardCredit`, so the
 * page follows the permissions settings when they plug in there. A bio shows
 * only because the database sent one, which it does only for a Public
 * profile.
 */
export function shownProfile(reply: ProfileReply | null): ProfileShown | null {
  if (!reply || reply.avatar == null) return null;
  const name = reply.displayName?.trim() || null;
  const credit = cardCredit({ displayName: name, avatar: reply.avatar as AvatarId, visibility: name ? 'public' : 'anonymous' });
  if (!credit.avatar || !credit.avatarLabel) return null;
  return {
    avatar: credit.avatar,
    avatarLabel: credit.avatarLabel,
    name: credit.name,
    bio: reply.bio?.trim() || null,
    socialLinks: shownSocialLinks(reply.socialLinks),
  };
}
