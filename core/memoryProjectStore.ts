/**
 * A `ProjectStore`, `ProjectListStore` and `TagStore` that keep projects and tags in memory,
 * acting as one member. Core's tests use it so the rules can be checked
 * without a database; like the real tables, it sets the adder for you,
 * stamps the time, refuses a name or slug already on the list, gives a new
 * project a slug made from its name, and clears the parent of a deleted
 * project's sub-projects. A tag gets a slug too, and its related tags are kept
 * once per pair and read both ways; deleting a tag drops its relations.
 * A project's tags are kept once per pair; deleting the project or the tag drops
 * its pairs (WC-249).
 * Two stores given the same `rows`, `relations` and `projectTags` are two members looking
 * at one Projects. Given an engagement store, a new project or tag is scored
 * for the member who added it, as `forum_topics_score` and
 * `forum_tags_score` do; if the engagement cannot be written, the project or
 * tag is not saved either.
 */
import { recordEngagement, type EngagementStore } from './game.ts';
import { CoreError } from './tool.ts';
import {
  findProjectEntryByName,
  projectNameKey as key,
  projectSlug,
  uniqueProjectSlug,
  type ProjectEntry,
  type ProjectKind,
  type ProjectStore,
  type ProjectTag,
  type Project,
  type NewProjectEntryRow,
  type TagChangeRow,
  type TagStore,
  type ProjectChangeRow,
  type ProjectListStore,
  type ProjectTagPair,
  type ProjectTagStore,
} from './projects.ts';

let next = 1;

const isProject = (r: ProjectEntry): r is Project => r.kind === 'project';
/** A stored tag: everything but its related tags, which live in `relations`. */
type StoredTag = Omit<ProjectTag, 'relatedIds'>;
const isTag = (r: ProjectEntry): r is StoredTag => r.kind === 'tag';

export class MemoryProjectStore implements ProjectStore, ProjectListStore, TagStore, ProjectTagStore {
  readonly rows: ProjectEntry[];
  /** Each pair of related tags, once, smaller id first, as the table keeps them. */
  readonly relations: [string, string][];
  /** Each project-and-tag pair, once, as `forum_topic_tags` keeps them. */
  readonly projectTags: ProjectTagPair[];
  private readonly memberId: string;
  private readonly engagements: EngagementStore | null;

  constructor(
    memberId = 'member-1',
    rows: ProjectEntry[] = [],
    relations: [string, string][] = [],
    engagements: EngagementStore | null = null,
    projectTags: ProjectTagPair[] = [],
  ) {
    this.memberId = memberId;
    this.rows = rows;
    this.relations = relations;
    this.engagements = engagements;
    this.projectTags = projectTags;
  }

  async insert(kind: ProjectKind, row: NewProjectEntryRow): Promise<ProjectEntry> {
    if (this.rows.some((r) => r.kind === kind && key(r.name) === key(row.name))) {
      throw new CoreError(`There is already a ${kind} called "${row.name}".`);
    }
    const now = new Date().toISOString();
    const base: ProjectEntry = { ...row, kind, id: `${kind}-${next++}`, createdBy: this.memberId, createdAt: now };
    const project = (): Project => ({
      ...base,
      kind: 'project',
      slug: uniqueProjectSlug(projectSlug(row.name), this.rows.filter(isProject).map((t) => t.slug)),
      description: '',
      details: '',
      parentId: null,
      updatedAt: now,
    });
    const tag = (): StoredTag => ({
      ...base,
      kind: 'tag',
      slug: uniqueProjectSlug(projectSlug(row.name, 'tag'), this.rows.filter(isTag).map((t) => t.slug)),
      description: '',
      details: '',
      updatedAt: now,
    });
    const entry: ProjectEntry = kind === 'project' ? project() : tag();
    // Scored in the same save, before it lands: no engagement, no entry.
    if (this.engagements) {
      const scored = kind === 'project' ? 'added_a_forum_topic' : 'added_a_forum_tag';
      await recordEngagement(this.engagements, { memberId: this.memberId, kind: scored, tool: row.tool });
    }
    this.rows.push(entry);
    return { ...entry };
  }

  async findByName(kind: ProjectKind, name: string): Promise<ProjectEntry | null> {
    const found = findProjectEntryByName(this.rows.filter((r) => r.kind === kind), name);
    return found ? { ...found } : null;
  }

  async listProjects(): Promise<Project[]> {
    return this.rows.filter(isProject).map((t) => ({ ...t }));
  }

  async updateProject(id: string, row: ProjectChangeRow): Promise<Project> {
    const project = this.rows.filter(isProject).find((t) => t.id === id);
    if (!project) throw new CoreError('That project was not found. It may have been deleted.');
    const others = this.rows.filter(isProject).filter((t) => t.id !== id);
    if (others.some((t) => key(t.name) === key(row.name))) throw new CoreError(`There is already a project called "${row.name}".`);
    if (others.some((t) => t.slug === row.slug)) throw new CoreError(`The slug "${row.slug}" is already used by another project.`);
    Object.assign(project, row, { updatedAt: new Date().toISOString() });
    return { ...project };
  }

  async setProjectParent(id: string, parentId: string | null): Promise<Project> {
    const project = this.rows.filter(isProject).find((t) => t.id === id);
    if (!project) throw new CoreError('That project was not found. It may have been deleted.');
    Object.assign(project, { parentId, updatedAt: new Date().toISOString() });
    return { ...project };
  }

  async deleteProject(id: string): Promise<void> {
    const at = this.rows.findIndex((r) => isProject(r) && r.id === id);
    if (at < 0) throw new CoreError('That project was not found. It may have been deleted.');
    this.rows.splice(at, 1);
    for (const t of this.rows.filter(isProject)) if (t.parentId === id) t.parentId = null;
    this.dropProjectTags((p) => p.projectId === id);
  }

  private related(id: string): string[] {
    return this.relations.flatMap(([a, b]) => (a === id ? [b] : b === id ? [a] : []));
  }

  async listTags(): Promise<ProjectTag[]> {
    return this.rows.filter(isTag).map((t) => ({ ...t, relatedIds: this.related(t.id) }));
  }

  async updateTag(id: string, row: TagChangeRow): Promise<ProjectTag> {
    const tag = this.rows.filter(isTag).find((t) => t.id === id);
    if (!tag) throw new CoreError('That tag was not found. It may have been deleted.');
    const others = this.rows.filter(isTag).filter((t) => t.id !== id);
    if (others.some((t) => key(t.name) === key(row.name))) throw new CoreError(`There is already a tag called "${row.name}".`);
    if (others.some((t) => t.slug === row.slug)) throw new CoreError(`The slug "${row.slug}" is already used by another tag.`);
    // Like the table's "once" check and foreign keys: checked before anything changes.
    for (const other of row.relatedIds) {
      if (other === id) throw new CoreError('A tag cannot be related to itself.');
      if (!others.some((t) => t.id === other)) throw new CoreError('One of the chosen related tags was not found.');
    }
    const { relatedIds, ...columns } = row;
    Object.assign(tag, columns, { updatedAt: new Date().toISOString() });
    this.dropRelations(id);
    for (const other of new Set(relatedIds)) this.relations.push(other < id ? [other, id] : [id, other]);
    return { ...tag, relatedIds: this.related(id) };
  }

  async deleteTag(id: string): Promise<void> {
    const at = this.rows.findIndex((r) => isTag(r) && r.id === id);
    if (at < 0) throw new CoreError('That tag was not found. It may have been deleted.');
    this.rows.splice(at, 1);
    this.dropRelations(id);
    this.dropProjectTags((p) => p.tagId === id);
  }

  private dropRelations(id: string): void {
    for (let i = this.relations.length - 1; i >= 0; i--) {
      if (this.relations[i].includes(id)) this.relations.splice(i, 1);
    }
  }

  async projectTagIds(projectId: string): Promise<string[]> {
    return this.projectTags.filter((p) => p.projectId === projectId).map((p) => p.tagId);
  }

  async attachProjectTag(projectId: string, tagId: string): Promise<void> {
    // Like the table's foreign keys and primary key.
    if (!this.rows.some((r) => isProject(r) && r.id === projectId)) throw new CoreError('That project was not found. It may have been deleted.');
    if (!this.rows.some((r) => isTag(r) && r.id === tagId)) throw new CoreError('That tag was not found. It may have been deleted.');
    if (this.projectTags.some((p) => p.projectId === projectId && p.tagId === tagId)) throw new CoreError('That project already carries that tag.');
    this.projectTags.push({ projectId, tagId });
  }

  async detachProjectTag(projectId: string, tagId: string): Promise<void> {
    const at = this.projectTags.findIndex((p) => p.projectId === projectId && p.tagId === tagId);
    if (at < 0) throw new CoreError('That tag was not on the project.');
    this.projectTags.splice(at, 1);
  }

  private dropProjectTags(match: (p: ProjectTagPair) => boolean): void {
    for (let i = this.projectTags.length - 1; i >= 0; i--) {
      if (match(this.projectTags[i])) this.projectTags.splice(i, 1);
    }
  }
}
