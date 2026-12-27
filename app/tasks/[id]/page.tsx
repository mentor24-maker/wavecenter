import Link from "next/link";
import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import type { TaskStatus } from "../../../core/tasks.ts";
import { taskScore, taskScoreLine } from "../../../core/taskScore.ts";
import { headerPoints, type HeaderPoints } from "../../lib/engagementStore";
import { headerName } from "../../lib/memberProfileStore";
import { headerIsAdmin, myRoleAndPermissions } from "../../lib/memberRoleStore";
import { listProjectEntries } from "../../lib/projectStore";
import { currentUser, SIGN_IN_CHECK_FAILED, supabaseForRequest, supabaseSettings } from "../../lib/supabase";
import { loadComments, loadFiles } from "../../lib/taskReads";
import { fromRow } from "../../lib/taskStore";
import { MessageProvider } from "../../MessageStrip";
import SiteHeader from "../../SiteHeader";
import { fullDate, PRIORITY_LABEL, rowControls } from "../listView.ts";
import ProjectPicker from "./ProjectPicker";
import { ratingFromRow, type AiRatingRow } from "../scoreView.ts";
import TaskScore from "../TaskScore";
import TaskDiscussion from "./TaskDiscussion";
import TaskChats from "./TaskChats";
import { taskChatPanel } from "./taskChatPanel";
import TitleRow from "../../TitleRow";

const STATUS_LABEL: Record<TaskStatus, string> = { proposed: "Proposed", todo: "To do", doing: "Doing", done: "Done" };

/** A task id is a UUID; anything else cannot be a task, so it is not asked for. */
const TASK_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * One task on its own page: everything WaveCenter knows about it, and its
 * Discussion, closed until clicked. Read through the signed-in member's own
 * session, so row-level security decides what comes back: every member may
 * read every task (Dane, 2026-10-27) and every comment (Dane, 2026-11-12,
 * WC-172), and the Discussion updates live. Beside the details, the
 * member's own private chats about the task (TaskChats.tsx, WC-175). The one thing
 * edited here is its project (ProjectPicker.tsx, WC-332), by a member who may
 * change the task; other editing stays on the list. A visitor who is not signed in is
 * sent to sign in, and every missing or failed part says why (rule 7).
 */
export default async function TaskPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ chat?: string | string[] }> }) {
  const { id } = await params;
  const { chat: chatParam } = await searchParams;
  const openChatId = typeof chatParam === "string" ? chatParam : null;
  const supabase = await supabaseForRequest();
  const { user, checkFailed } = supabase ? await currentUser(supabase) : { user: null, checkFailed: false };
  if (supabase && !user && !checkFailed) redirect("/sign-in");

  if (!supabase || !user) {
    return (
      <Shell>
        <p className="error" role="alert">
          {!supabase ? "This copy of WaveCenter has no database settings, so there is no task to show." : SIGN_IN_CHECK_FAILED}
        </p>
      </Shell>
    );
  }

  const [name, isAdmin, points, read] = await Promise.all([
    headerName(supabase, user),
    headerIsAdmin(supabase, user.id),
    headerPoints(supabase, user.id),
    TASK_ID.test(id) ? supabase.from("tasks").select().eq("id", id).maybeSingle() : { data: null, error: null },
  ]);
  if (read.error) {
    return (
      <Shell name={name} isAdmin={isAdmin} points={points}>
        <p className="error" role="alert">
          This task could not be loaded: {read.error.message}. Nothing has been lost; try reloading the page.
        </p>
      </Shell>
    );
  }
  if (!read.data) {
    return (
      <Shell name={name} isAdmin={isAdmin} points={points}>
        <p className="error" role="alert">This task was not found. It may have been deleted, or the link may be wrong.</p>
      </Shell>
    );
  }

  const task = fromRow(read.data);
  const mine = task.ownerId === user.id;
  const [parent, subTasks, files, comments, rating, votes, chatPanel, projects, mayEdit] = await Promise.all([
    task.parentTaskId
      ? supabase.from("tasks").select("id, title").eq("id", task.parentTaskId).maybeSingle()
      : Promise.resolve(null),
    supabase.from("tasks").select("id, title, status").eq("parent_task_id", task.id).order("position").order("created_at"),
    loadFiles(supabase, task.id),
    loadComments(supabase, task.id),
    // The parts of its points (core/taskScore.ts): the newest AI rating and every member's votes.
    supabase.from("ai_task_ratings")
      .select("scope, difficulty, relevance, demand, ai_score, instruction_version, created_at, ai_task_model_ratings(model, scope, difficulty, relevance, demand, scope_reason, difficulty_reason, relevance_reason, demand_reason)")
      .eq("task_id", task.id)
      .order("created_at", { ascending: false }).order("seq", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("task_votes").select("member_id, points").eq("task_id", task.id),
    // The member's own private chats about this task, and who they may chat with.
    taskChatPanel(supabase, user.id, task, openChatId),
    listProjectEntries(supabase, "project").then(
      (list) => ({ list: list.map((p) => ({ id: p.id, name: p.name })), error: null }),
      (err: unknown) => ({ list: [], error: err instanceof Error ? err.message : String(err) }),
    ),
    // Whether this member's role lets them change this task; null when that could not be read.
    myRoleAndPermissions(supabase, user.id).then(
      ({ role, permissions }) => rowControls({ roleName: role, permissions }, mine).edit,
      () => null,
    ),
  ]);
  const project = projects.list.find((p) => p.id === task.projectId);
  const scoreError = rating.error?.message ?? votes.error?.message ?? null;
  const score = scoreError
    ? null
    : taskScore(task, rating.data?.ai_score ?? null, (votes.data ?? []).map((v) => ({ memberId: v.member_id, points: v.points })));
  const aiRating = !scoreError && rating.data ? ratingFromRow(rating.data as unknown as AiRatingRow) : null;
  const done = task.status === "done";
  // A comment's files show in its Discussion, not in the task's own list.
  const taskFiles = files.files.filter((f) => !f.commentId);
  const commentFiles = files.files.filter((f) => f.commentId);

  return (
    <Shell name={name} isAdmin={isAdmin} points={points} title={task.title}>
      {task.status === "proposed" && (
        <p className="note proposed-notice" role="status">
          {mine ? "Your task was added as Proposed." : "This task is Proposed."} An admin needs to approve it before work starts.
        </p>
      )}
      <div className="task-top">
      <dl className="task-facts box">
        <dt>Status</dt>
        <dd>{STATUS_LABEL[task.status] ?? task.status}</dd>
        <dt>Priority</dt>
        <dd>{PRIORITY_LABEL[task.priority] ?? task.priority}</dd>
        <dt>Points</dt>
        <dd>
          {task.points ?? 0}
          <br />
          {score ? (
            <span className="note">{taskScoreLine(score)}</span>
          ) : (
            <span className="note">How they were worked out could not be loaded; see "How this task is scored" below.</span>
          )}
        </dd>
        <dt>Project</dt>
        <dd>
          {projects.error ? (
            <span className="error" role="alert">The project could not be loaded: {projects.error}. Try reloading the page.</span>
          ) : (
            <>
              {project ? <Link href={`/projects/items/${project.id}`}>{project.name}</Link> : <span className="note">No project.</span>}
              {mayEdit && <ProjectPicker key={task.projectId ?? ""} taskId={task.id} taskTitle={task.title} projectId={task.projectId} projects={projects.list} />}
              {mayEdit === null && <span className="note"> Your role could not be read, so it cannot be changed until you reload.</span>}
            </>
          )}
        </dd>
        <dt>Made by</dt>
        <dd>{mine ? "You" : `Member ${task.ownerId.slice(0, 8)}`}</dd>
        <dt>Created</dt>
        <dd><time dateTime={task.createdAt}>{fullDate(task.createdAt)}</time></dd>
        <dt>Last changed</dt>
        <dd><time dateTime={task.updatedAt}>{fullDate(task.updatedAt)}</time></dd>
        <dt>Completed</dt>
        <dd>{task.completedAt ? <time dateTime={task.completedAt}>{fullDate(task.completedAt)}</time> : "Not done yet"}</dd>
        {task.agentTicketUrl && (
          <>
            <dt>AI agents</dt>
            <dd>
              {done ? "Was with AI agents" : "With AI agents"} ·{" "}
              <a href={task.agentTicketUrl} target="_blank" rel="noreferrer">ticket</a>
            </dd>
          </>
        )}
        {!task.agentTicketUrl && task.agentSelected && (
          <>
            <dt>AI agents</dt>
            <dd>Ticked for AI agents, not handed over yet</dd>
          </>
        )}
      </dl>
      <TaskChats me={user.id} taskId={task.id} taskTitle={task.title} live={liveSettings()} {...chatPanel} />
      </div>

      <h2>Details</h2>
      {task.notes ? <p className="task-notes">{task.notes}</p> : <p className="note">No details written.</p>}

      <TaskScore score={score} rating={aiRating} error={scoreError} />

      <h2>Parent Task</h2>
      {!task.parentTaskId ? (
        <p className="note">No parent task.</p>
      ) : !parent || parent.error ? (
        <p className="error" role="alert">
          The parent task could not be loaded{parent?.error ? `: ${parent.error.message}` : ""}. Try reloading the page.
        </p>
      ) : !parent.data ? (
        <p className="note">Its parent task has been deleted.</p>
      ) : (
        <p><Link href={`/tasks/${parent.data.id}`}>{parent.data.title}</Link></p>
      )}

      <h2>Sub-tasks</h2>
      {subTasks.error ? (
        <p className="error" role="alert">The sub-tasks could not be loaded: {subTasks.error.message}. Try reloading the page.</p>
      ) : !subTasks.data?.length ? (
        <p className="note">No sub-tasks.</p>
      ) : (
        <ul className="task-links">
          {subTasks.data.map((s) => (
            <li key={s.id}>
              <Link href={`/tasks/${s.id}`}>{s.title}</Link>{" "}
              <span className="note">· {STATUS_LABEL[s.status as TaskStatus] ?? s.status}</span>
            </li>
          ))}
        </ul>
      )}

      <section className="files-box box">
        <h2>Files</h2>
        {files.error ? (
          <p className="error" role="alert">The attached files could not be loaded: {files.error}. They have not been lost; try reloading the page.</p>
        ) : !taskFiles.length ? (
          <p className="note">No files attached.</p>
        ) : (
          <ul className="files">
            {taskFiles.map((f) => (
              <li key={f.id}>
                {!f.url ? (
                  <span className="note">{f.name} (no link could be made; try reloading)</span>
                ) : f.image ? (
                  <a href={f.url} target="_blank" rel="noopener noreferrer" title={f.name}>
                    {/* A signed link to a private file: plain <img>, not next/image, which would fetch it through the web server. */}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={f.url} alt={f.name} className="thumb" />
                  </a>
                ) : (
                  <a href={f.url}>{f.name}</a>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {comments.error ? (
        <details className="task-discussion box">
          <summary>Discussion</summary>
          <p className="error" role="alert">
            Discussion comments could not be loaded: {comments.error}. They have not been lost; try reloading the page.
          </p>
        </details>
      ) : (
        <TaskDiscussion
          taskId={task.id}
          taskTitle={task.title}
          comments={comments.comments}
          files={commentFiles}
          userId={user.id}
          canAttach={mine}
          live={liveSettings()}
        />
      )}
    </Shell>
  );
}

/**
 * What the Discussion needs to listen live: the project address and the
 * public anon key, read now, per request, never baked in at build (rule 4).
 * Never the service key (rule 3).
 */
function liveSettings() {
  const settings = supabaseSettings();
  return "missing" in settings ? null : { url: settings.url, anonKey: settings.anonKey };
}

/** The frame every state of the page shares: header, title, and the way back. */
function Shell({ name, isAdmin, points, title, children }: { name?: string; isAdmin?: boolean; points?: HeaderPoints; title?: string; children: ReactNode }) {
  return (
    <>
      <SiteHeader name={name} isAdmin={isAdmin} points={points} />
      <MessageProvider>
        <main>
          <TitleRow title={title ?? "Task"} trail={[{ label: "Tasks", href: "/tasks" }]} />
          <div className="panel">{children}</div>
        </main>
      </MessageProvider>
    </>
  );
}
