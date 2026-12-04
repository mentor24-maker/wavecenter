/**
 * The Projects section's projects and tags, and the only path for adding one.
 *
 * The Projects is where members collaboratively curate projects, tags and threads
 * to discuss and exchange ideas, aiming at proposals (Dane, 2026-11-04). Its
 * first section (WC-178, 2026-11-15) is two lists side by side: projects on the
 * left, tags on the right, each with its own Add box over a table. A project
 * and a tag have the same shape: a name, who added it, the tool, and when.
 *
 * Every member reads every project and tag and may add one. Names are unique
 * without regard to capitals or surrounding spaces. A project can be opened,
 * changed and deleted, and can have a parent project (WC-183, below); a tag
 * can too, and has related tags in place of a parent (WC-186, below).
 * A project can carry tags (WC-249, at the end). Threads come later. Core does not know about Supabase: it talks to a
 * `ProjectStore`, a thin adapter a client supplies. The plain-words description
 * of the tables is docs/DATA_MODEL.md.
 */
import { CoreError, requireTool } from './tool.ts';

/** The two kinds of Projects entry, and their table words. */
export const PROJECT_KINDS = ['project', 'tag'] as const;
export type ProjectKind = (typeof PROJECT_KINDS)[number];

/** The longest name a project or tag may have, in characters. */
export const PROJECT_NAME_MAX = 80;

/** One row of `forum_topics` or `forum_tags`, in core's own names. */
export interface ProjectEntry {
  id: string;
  kind: ProjectKind;
  name: string;
  /** The member who added it; null once their account is deleted. */
  createdBy: string | null;
  tool: string;
  createdAt: string;
}

/** The fields a store writes for a new entry. The adder is the signed-in member. */
export interface NewProjectEntryRow {
  name: string;
  tool: string;
}

/** What core needs from storage. Every value it writes was decided here. */
export interface ProjectStore {
  insert(kind: ProjectKind, row: NewProjectEntryRow): Promise<ProjectEntry>;
  /** The entry of this kind whose name matches, ignoring capitals and surrounding spaces; null if none. */
  findByName(kind: ProjectKind, name: string): Promise<ProjectEntry | null>;
}

/** The form of a name two entries may not share: no surrounding spaces, no capitals. */
export function projectNameKey(name: string): string {
  return name.trim().toLowerCase();
}

/**
 * The entry among `entries` whose name matches `name`, ignoring capitals and
 * surrounding spaces; null if none. A plain string comparison, so no
 * character in a name ("*", "%", "_") is ever read as a wildcard.
 */
export function findProjectEntryByName(entries: readonly ProjectEntry[], name: string): ProjectEntry | null {
  const key = projectNameKey(name);
  return entries.find((e) => projectNameKey(e.name) === key) ?? null;
}

function requireKind(kind: unknown): ProjectKind {
  if (!PROJECT_KINDS.includes(kind as ProjectKind)) {
    throw new CoreError(`A Projects entry is a ${PROJECT_KINDS.join(' or a ')}; got "${String(kind)}".`);
  }
  return kind as ProjectKind;
}

/** The name trimmed, or a plain-words refusal. */
export function requireProjectName(kind: ProjectKind, name: unknown): string {
  if (typeof name !== 'string' || name.trim() === '') {
    throw new CoreError(`A ${kind} needs a name, and it cannot be blank.`);
  }
  const trimmed = name.trim();
  if ([...trimmed].length > PROJECT_NAME_MAX) {
    throw new CoreError(`A ${kind}'s name can be at most ${PROJECT_NAME_MAX} characters; this one has ${[...trimmed].length}.`);
  }
  return trimmed;
}

/** Add a project or a tag on behalf of `tool`. Any member may add one; a name already on the list is refused. */
export async function addProjectEntry(store: ProjectStore, kind: ProjectKind, name: unknown, tool: string): Promise<ProjectEntry> {
  const k = requireKind(kind);
  const row: NewProjectEntryRow = { tool: requireTool(tool), name: requireProjectName(k, name) };
  const existing = await store.findByName(k, row.name);
  if (existing) throw new CoreError(`There is already a ${k} called "${existing.name}".`);
  return store.insert(k, row);
}

// ---------------------------------------------------------------------------
// A project's details, changing it and deleting it (WC-183, 2026-11-22).
//
// A project also has a slug (its short web-address name), a one-line
// description, rich-text details (core/richText.ts, stored as plain words)
// and a parent project. Who may change or delete a project: the member who added
// it, and admins (Dane, 2026-11-22, "A"). Deleting a project leaves its
// sub-projects in place with no parent. Tags stay as they are.
// ---------------------------------------------------------------------------

/** The longest slug, description and details, in characters. */
export const PROJECT_SLUG_MAX = 80;
export const PROJECT_DESCRIPTION_MAX = 500;
export const PROJECT_DETAILS_MAX = 10000;

/** A project with everything its details page shows. */
export interface Project extends ProjectEntry {
  kind: 'project';
  slug: string;
  description: string;
  /** Rich text in the core/richText.ts format: plain words, never HTML. */
  details: string;
  parentId: string | null;
  updatedAt: string;
}

/** The columns an edit writes, every one decided here. */
export interface ProjectChangeRow {
  name: string;
  slug: string;
  description: string;
  details: string;
  parentId: string | null;
}

/** What a member types on the edit page. A blank slug means "make one from the name". */
export interface ProjectEdit {
  name: unknown;
  slug?: unknown;
  description?: unknown;
  details?: unknown;
  parentId?: unknown;
}

/** Who is asking: their id, and whether they are an admin. */
export interface ProjectActor {
  memberId: string;
  isAdmin: boolean;
}

/** What core needs from storage to change and delete projects. */
export interface ProjectListStore {
  listProjects(): Promise<Project[]>;
  /** Write the change and return the project as saved. Throws if nothing was saved. */
  updateProject(id: string, row: ProjectChangeRow): Promise<Project>;
  /** Write only the project's parent (null for none) and return the project as saved. Throws if nothing was saved. */
  setProjectParent(id: string, parentId: string | null): Promise<Project>;
  /** Delete the project; its sub-projects keep going with no parent. Throws if nothing was deleted. */
  deleteProject(id: string): Promise<void>;
}

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * The slug a name suggests: lower case, every run of anything but a-z and
 * 0-9 turned into one hyphen, no hyphen at either end, at most 80
 * characters; `fallback` ("project", or "tag" for a tag) if nothing is left.
 * The database's forum_topic_slug_from() and forum_tag_slug_from() make the
 * same one.
 */
export function projectSlug(name: string, fallback = 'project'): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, PROJECT_SLUG_MAX)
    .replace(/-+$/, '');
  return slug || fallback;
}

/** `base`, or `base-2`, `base-3`… whichever no slug in `taken` already is. */
export function uniqueProjectSlug(base: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  if (!used.has(base)) return base;
  for (let n = 2; ; n++) {
    const suffix = `-${n}`;
    const slug = `${base.slice(0, PROJECT_SLUG_MAX - suffix.length).replace(/-+$/, '')}${suffix}`;
    if (!used.has(slug)) return slug;
  }
}

/** May this member change or delete this project or tag? Its adder, or an admin. */
export function mayChangeProject(project: Pick<ProjectEntry, 'createdBy'>, actor: ProjectActor): boolean {
  return actor.isAdmin || (project.createdBy !== null && project.createdBy === actor.memberId);
}

/** The ids of every project under `id`, at any depth (not `id` itself). */
export function projectDescendants(projects: readonly Pick<Project, 'id' | 'parentId'>[], id: string): Set<string> {
  const children = new Map<string, string[]>();
  for (const t of projects) {
    if (t.parentId) children.set(t.parentId, [...(children.get(t.parentId) ?? []), t.id]);
  }
  const found = new Set<string>();
  const stack = [...(children.get(id) ?? [])];
  while (stack.length) {
    const next = stack.pop()!;
    if (found.has(next) || next === id) continue;
    found.add(next);
    stack.push(...(children.get(next) ?? []));
  }
  return found;
}

/** The projects `id` may have as its parent: every other project that is not under it. */
export function possibleParents<T extends Pick<Project, 'id' | 'parentId'>>(projects: readonly T[], id: string): T[] {
  const below = projectDescendants(projects, id);
  return projects.filter((t) => t.id !== id && !below.has(t.id));
}

/**
 * The projects this one may adopt as a sub-project (WC-185): every other project
 * that is not already directly under it and that it does not itself sit
 * under, at any depth (adopting one of those would make a loop).
 */
export function possibleSubProjects<T extends Pick<Project, 'id' | 'parentId'>>(projects: readonly T[], id: string): T[] {
  return projects.filter((t) => t.id !== id && t.parentId !== id && !projectDescendants(projects, t.id).has(id));
}

/** The projects directly under `id`, in the order given. */
export function subProjectsOf<T extends Pick<Project, 'parentId'>>(projects: readonly T[], id: string): T[] {
  return projects.filter((t) => t.parentId === id);
}

function optionalText(kind: ProjectKind, value: unknown, what: string, max: number): string {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') throw new CoreError(`A ${kind}'s ${what} must be words.`);
  const trimmed = value.trim();
  if ([...trimmed].length > max) {
    throw new CoreError(`A ${kind}'s ${what} can be at most ${max.toLocaleString('en-US')} characters; this one has ${[...trimmed].length.toLocaleString('en-US')}.`);
  }
  return trimmed;
}

function requireProjectSlug(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw new CoreError('A slug must be words.');
  const slug = value.trim();
  if (slug === '') return null;
  if (slug.length > PROJECT_SLUG_MAX) throw new CoreError(`A slug can be at most ${PROJECT_SLUG_MAX} characters; this one has ${slug.length}.`);
  if (!SLUG.test(slug)) {
    throw new CoreError(`"${slug}" cannot be a slug. Use lower-case letters, digits and single hyphens between them, such as "voting-rules".`);
  }
  return slug;
}

/** The name, slug, description and details an edit asks for, checked against the other entries of its kind. */
function requireEntryFields(
  kind: ProjectKind,
  edit: { name: unknown; slug?: unknown; description?: unknown; details?: unknown },
  others: readonly (ProjectEntry & { slug: string })[],
): { name: string; slug: string; description: string; details: string } {
  const name = requireProjectName(kind, edit.name);
  const twin = findProjectEntryByName(others, name);
  if (twin) throw new CoreError(`There is already a ${kind} called "${twin.name}".`);

  const typedSlug = requireProjectSlug(edit.slug);
  let slug: string;
  if (typedSlug === null) {
    slug = uniqueProjectSlug(projectSlug(name, kind), others.map((t) => t.slug));
  } else {
    const holder = others.find((t) => t.slug === typedSlug);
    if (holder) throw new CoreError(`The slug "${typedSlug}" is already used by the ${kind} "${holder.name}".`);
    slug = typedSlug;
  }

  const description = optionalText(kind, edit.description, 'description', PROJECT_DESCRIPTION_MAX);
  if (/[\r\n]/.test(description)) throw new CoreError(`A ${kind}'s description is one line; put longer words in its details.`);
  const details = optionalText(kind, edit.details, 'details', PROJECT_DETAILS_MAX);
  return { name, slug, description, details };
}

function findProject(projects: readonly Project[], id: unknown): Project {
  const project = typeof id === 'string' ? projects.find((t) => t.id === id) : undefined;
  if (!project) throw new CoreError('That project was not found. It may have been deleted.');
  return project;
}

function requireMay(project: Project, actor: ProjectActor, verb: string): void {
  if (!mayChangeProject(project, actor)) {
    throw new CoreError(`Only the member who added "${project.name}", or an admin, can ${verb} it.`);
  }
}

/**
 * Change a project's name, slug, description, details and parent on behalf of
 * `tool`. Refuses, in plain words: someone who may not, a name or slug
 * another project has, a badly formed slug, over-long words, a parent that is
 * not there, and a parent that would make a loop (the project itself, or one
 * of its own sub-projects at any depth).
 */
export async function editProject(store: ProjectListStore, id: string, edit: ProjectEdit, actor: ProjectActor, tool: string): Promise<Project> {
  requireTool(tool);
  const projects = await store.listProjects();
  const project = findProject(projects, id);
  requireMay(project, actor, 'change');
  const others = projects.filter((t) => t.id !== project.id);

  const fields = requireEntryFields('project', edit, others);

  const parentId = requireParent(projects, project, edit.parentId);
  return store.updateProject(project.id, { ...fields, parentId });
}

/** The parent id to write (null for none), or a plain-words refusal: not there, itself, or a loop. */
function requireParent(projects: readonly Project[], project: Project, parentId: unknown): string | null {
  if (parentId === undefined || parentId === null || parentId === '') return null;
  if (parentId === project.id) throw new CoreError('A project cannot be its own parent.');
  const parent = projects.find((t) => t.id === parentId);
  if (!parent) throw new CoreError('The chosen parent project was not found. It may have been deleted; choose another.');
  if (projectDescendants(projects, project.id).has(parent.id)) {
    throw new CoreError(`"${parent.name}" is already under "${project.name}", so it cannot also be its parent.`);
  }
  return parent.id;
}

/**
 * Set or clear one project's parent and nothing else, on behalf of `tool`
 * (WC-185): the "Parent project" dropdown on a project's details page, and its
 * "Adopt a sub-project" dropdown, which is this same call with the chosen
 * project as `projectId` and the page's project as `parentId`. Only the moved
 * project's adder or an admin may. Refuses, in plain words: a project that is
 * not there, itself as parent, and a loop at any depth.
 */
export async function setProjectParent(store: ProjectListStore, projectId: unknown, parentId: unknown, actor: ProjectActor, tool: string): Promise<Project> {
  requireTool(tool);
  const projects = await store.listProjects();
  const project = findProject(projects, projectId);
  requireMay(project, actor, 'move');
  return store.setProjectParent(project.id, requireParent(projects, project, parentId));
}

/** Delete a project on behalf of `tool`. Its sub-projects stay, with no parent. Only its adder or an admin may. */
export async function deleteProject(store: ProjectListStore, id: string, actor: ProjectActor, tool: string): Promise<void> {
  requireTool(tool);
  const project = findProject(await store.listProjects(), id);
  requireMay(project, actor, 'delete');
  await store.deleteProject(project.id);
}

// ---------------------------------------------------------------------------
// A tag's details, its related tags, changing it and deleting it (WC-186,
// 2026-11-22).
//
// A tag has the same fields as a project (Dane chose "B" on the ticket): a
// slug, a one-line description and rich-text details. In place of a parent
// it has related tags: a two-way list, so relating Voting to Budget shows
// Voting on Budget too. Who may change or delete a tag is the same as for a
// project: its adder, and admins. Deleting a tag takes it off every other
// tag's related tags.
// ---------------------------------------------------------------------------

/** A tag with everything its page shows. */
export interface ProjectTag extends ProjectEntry {
  kind: 'tag';
  slug: string;
  description: string;
  /** Rich text in the core/richText.ts format: plain words, never HTML. */
  details: string;
  /** The ids of the tags it is related to, both ways. */
  relatedIds: string[];
  updatedAt: string;
}

/** The columns and relations an edit writes, every one decided here. */
export interface TagChangeRow {
  name: string;
  slug: string;
  description: string;
  details: string;
  /** Every tag it is related to after the save, no repeats, never itself. */
  relatedIds: string[];
}

/** What a member sends from the edit page. A blank slug means "make one from the name". */
export interface TagEdit {
  name: unknown;
  slug?: unknown;
  description?: unknown;
  details?: unknown;
  relatedIds?: unknown;
}

/** What core needs from storage to change and delete tags. */
export interface TagStore {
  listTags(): Promise<ProjectTag[]>;
  /** Write the change and the related tags together, and return the tag as saved. Throws if nothing was saved. */
  updateTag(id: string, row: TagChangeRow): Promise<ProjectTag>;
  /** Delete the tag and its relations. Throws if nothing was deleted. */
  deleteTag(id: string): Promise<void>;
}

/** May this member change or delete this tag? Its adder, or an admin: the same rule as a project. */
export const mayChangeTag = mayChangeProject;

function findTag(tags: readonly ProjectTag[], id: unknown): ProjectTag {
  const tag = typeof id === 'string' ? tags.find((t) => t.id === id) : undefined;
  if (!tag) throw new CoreError('That tag was not found. It may have been deleted.');
  return tag;
}

function requireMayTag(tag: ProjectTag, actor: ProjectActor, verb: string): void {
  if (!mayChangeTag(tag, actor)) {
    throw new CoreError(`Only the member who added "${tag.name}", or an admin, can ${verb} it.`);
  }
}

/** The related tags asked for, checked: a list of tags that are there, not this one; a repeat counts once. */
function requireRelated(tag: ProjectTag, tags: readonly ProjectTag[], value: unknown): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new CoreError('Related tags must be a list of tags.');
  const ids: string[] = [];
  for (const id of value) {
    if (id === tag.id) throw new CoreError('A tag cannot be related to itself.');
    if (typeof id !== 'string' || !tags.some((t) => t.id === id)) {
      throw new CoreError('One of the chosen related tags was not found. It may have been deleted; reload and choose again.');
    }
    if (!ids.includes(id)) ids.push(id);
  }
  return ids;
}

/**
 * Change a tag's name, slug, description, details and related tags on behalf
 * of `tool`. Refuses, in plain words: someone who may not, a name or slug
 * another tag has, a badly formed slug, over-long words, a related tag that
 * is not there, and the tag itself as one of its related tags.
 */
export async function editTag(store: TagStore, id: string, edit: TagEdit, actor: ProjectActor, tool: string): Promise<ProjectTag> {
  requireTool(tool);
  const tags = await store.listTags();
  const tag = findTag(tags, id);
  requireMayTag(tag, actor, 'change');
  const fields = requireEntryFields('tag', edit, tags.filter((t) => t.id !== tag.id));
  const relatedIds = requireRelated(tag, tags, edit.relatedIds);
  return store.updateTag(tag.id, { ...fields, relatedIds });
}

/** Delete a tag on behalf of `tool`; it leaves every other tag's related tags. Only its adder or an admin may. */
export async function deleteTag(store: TagStore, id: string, actor: ProjectActor, tool: string): Promise<void> {
  requireTool(tool);
  const tag = findTag(await store.listTags(), id);
  requireMayTag(tag, actor, 'delete');
  await store.deleteTag(tag.id);
}

// ---------------------------------------------------------------------------
// Tags on a project (WC-249, 2026-11-26).
//
// A project can carry tags: one pair per project and tag, never twice. Tagging a
// project is changing it, so only the project's adder or an admin attaches or
// removes a tag (mayChangeProject). Only an existing tag can be attached; a
// new one is made on the Projects' Tags list first. Deleting the project or the
// tag removes its pairs.
// ---------------------------------------------------------------------------

/** One project carrying one tag. */
export interface ProjectTagPair {
  projectId: string;
  tagId: string;
}

/** What core needs from storage to attach and remove a project's tags. */
export interface ProjectTagStore {
  listProjects(): Promise<Project[]>;
  listTags(): Promise<ProjectTag[]>;
  /** The ids of the tags this project carries now. */
  projectTagIds(projectId: string): Promise<string[]>;
  /** Store the pair. Throws if it was not saved. */
  attachProjectTag(projectId: string, tagId: string): Promise<void>;
  /** Remove the pair. Throws if it could not be removed. */
  detachProjectTag(projectId: string, tagId: string): Promise<void>;
}

/** The project and tag asked for, both there, and the actor allowed to tag the project; or a plain-words refusal. */
async function requireProjectAndTag(store: ProjectTagStore, projectId: unknown, tagId: unknown, actor: ProjectActor): Promise<{ project: Project; tag: ProjectTag }> {
  const project = findProject(await store.listProjects(), projectId);
  if (!mayChangeProject(project, actor)) {
    throw new CoreError(`Only the member who added "${project.name}", or an admin, can change its tags.`);
  }
  const tag = findTag(await store.listTags(), tagId);
  return { project, tag };
}

/**
 * Attach an existing tag to a project on behalf of `tool`, and return the ids
 * of the tags it carries afterwards. Attaching a tag it already carries
 * changes nothing. Refuses, in plain words: someone who is neither the
 * project's adder nor an admin, and a project or tag that is not there.
 */
export async function attachProjectTag(store: ProjectTagStore, projectId: unknown, tagId: unknown, actor: ProjectActor, tool: string): Promise<string[]> {
  requireTool(tool);
  const { project, tag } = await requireProjectAndTag(store, projectId, tagId, actor);
  const now = await store.projectTagIds(project.id);
  if (now.includes(tag.id)) return now;
  await store.attachProjectTag(project.id, tag.id);
  return store.projectTagIds(project.id);
}

/**
 * Remove a tag from a project on behalf of `tool`, and return the ids of the
 * tags it carries afterwards. Removing a tag it does not carry changes
 * nothing. Refuses the same as attachProjectTag.
 */
export async function detachProjectTag(store: ProjectTagStore, projectId: unknown, tagId: unknown, actor: ProjectActor, tool: string): Promise<string[]> {
  requireTool(tool);
  const { project, tag } = await requireProjectAndTag(store, projectId, tagId, actor);
  const now = await store.projectTagIds(project.id);
  if (!now.includes(tag.id)) return now;
  await store.detachProjectTag(project.id, tag.id);
  return store.projectTagIds(project.id);
}

/** The entries among `entries` whose ids are in `ids`, A to Z by name. */
export function entriesByName<T extends Pick<ProjectEntry, 'id' | 'name'>>(entries: readonly T[], ids: readonly string[]): T[] {
  return entries
    .filter((e) => ids.includes(e.id))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }));
}
