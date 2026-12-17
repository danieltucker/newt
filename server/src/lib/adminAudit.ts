import { Prisma } from '@prisma/client';

// The vocabulary of things an admin can do. Dotted `<target>.<verb>` so the
// audit view can group by prefix, and a closed set so a typo in a route handler
// is a compile error rather than a row nobody can filter for.
export const ADMIN_ACTIONS = {
  commentDelete: 'comment.delete',
  // The reversible pair. Hide is the same mechanism an enforcing moderation
  // task uses (Comment.hiddenAt), so a comment hidden by a person and one
  // hidden by the model are the same state, and unhide - restoring it - is
  // the "approve" a moderator needs the moment they disagree. Recorded
  // separately from comment.delete because one is recoverable and one is not,
  // and the audit trail should read that way without being interpreted.
  commentHide: 'comment.hide',
  commentUnhide: 'comment.unhide',
  postUnpublish: 'post.unpublish',
  userBan: 'user.ban',
  userUnban: 'user.unban',
  userPromote: 'user.promote',
  userDemote: 'user.demote',
  userDelete: 'user.delete',
  reportResolve: 'report.resolve',
  reportDismiss: 'report.dismiss',
  feedDisable: 'feed.disable',
  feedEnable: 'feed.enable',
  feedDelete: 'feed.delete',
  domainBlock: 'domain.block',
  domainUnblock: 'domain.unblock',
  // The signed-out front page. Recorded because it changes what every visitor
  // without an account sees first, which is the instance speaking for itself.
  frontPageAdd: 'frontpage.add',
  frontPageRemove: 'frontpage.remove',
  // AI tasks. Editing one changes a system prompt the instance will run
  // unattended, which is the whole of what an admin controls here, so the
  // config actions are recorded as carefully as the generations were.
  //
  // `ai.run` is the one action in this table that is *routine*: it fires on
  // every job the queue completes. That was true of `persona.generate` before
  // it and for the same reason — it is what answers "who told it to publish
  // that", and the answer being "the nightly pass, under this prompt" is
  // exactly as worth recording as a person having pressed a button.
  aiTaskCreate: 'task.create',
  aiTaskUpdate: 'task.update',
  aiTaskDelete: 'task.delete',
  aiRun: 'task.run',
  // Re-queueing a job that failed or was skipped. Routine rather than
  // destructive - it spends model time and nothing else - but recorded
  // because "who told it to try again" is the same question task.run answers,
  // and a rerun that keeps failing should be attributable.
  aiJobRerun: 'task.rerun',
  // Publishing a generated explore. Separate from ai.run because it is the
  // human decision in the loop: a thread is a page with a URL and a search
  // footprint, and the row that says who made it public is the one that
  // matters six months later.
  aiPublish: 'task.publish',
  // Pulling or deleting a model on the operator's own box. Destructive-adjacent
  // in both directions — a pull writes gigabytes to the host's disk, a delete
  // takes a model out from under whatever was configured to use it.
  modelPull: 'model.pull',
  modelDelete: 'model.purge',
  // The instance's own model endpoints. Recorded because changing which model
  // the site writes with, or pointing it at a different box, is a change to what
  // the server does on the network — not a preference.
  // `model.*`, not `siteModel.*`: the target half of these names is lowercase
  // throughout the table (`post.unpublish` for a BlogPost), and the audit view
  // groups on that prefix. The label below is what carries the full noun.
  siteModelCreate: 'model.create',
  siteModelUpdate: 'model.update',
  siteModelDelete: 'model.delete',
  // The private-host allowlist (lib/llm/privateHosts.ts). Adding a host widens
  // what the instance's model calls may reach on the operator's network — the
  // panel half of a decision that used to require shell access — so it is
  // recorded with the endpoint changes above, and readable in Admin → Audit.
  privateHostAdd: 'host.add',
  privateHostRemove: 'host.remove',
  // Personas (lib/personas.ts). The configuration actions are recorded like the
  // AI task ones — a persona is a prompt the instance runs under a name.
  // `persona.generate` is the *manual* generate: an admin pressing the button
  // and watching what comes back. The nightly pass is deliberately not here —
  // it is the instance keeping an appointment, and a row per persona per night
  // would drown the actions an operator actually took; its record is the log
  // line in runPersonaPass.
  personaCreate: 'persona.create',
  personaUpdate: 'persona.update',
  personaDelete: 'persona.delete',
  personaGenerate: 'persona.generate',
} as const;

export type AdminActionName = (typeof ADMIN_ACTIONS)[keyof typeof ADMIN_ACTIONS];

export type AdminTargetType =
  'comment' | 'blogPost' | 'user' | 'report' | 'feed' | 'domain' | 'persona' | 'siteModel' | 'aiTask'
  // A single queued job rather than the task that owns it: reruns target the
  // row, and the task is in the metadata. Jobs cascade away with their task,
  // but the audit row does not — same bargain every targetId here makes.
  | 'aiJob'
  | 'frontPageFeed' | 'privateHost';

export interface AdminActionInput {
  actorId: string;
  actorUsername: string;
  action: AdminActionName;
  targetType: AdminTargetType;
  targetId: string;
  /** Human-readable identity of the target, read *before* the action ran. */
  targetLabel: string;
  metadata?: Prisma.InputJsonValue;
}

// Any Prisma client — the real one, or the transactional client handed to a
// $transaction callback. Every caller passes the latter: an admin action and
// its audit row commit together or not at all, so the table can never be
// missing something that happened.
type Db = Pick<Prisma.TransactionClient, 'adminAction'>;

export async function recordAdminAction(db: Db, input: AdminActionInput): Promise<void> {
  await db.adminAction.create({
    data: {
      actorId: input.actorId,
      actorUsername: input.actorUsername,
      action: input.action,
      targetType: input.targetType,
      targetId: input.targetId,
      targetLabel: input.targetLabel,
      metadata: input.metadata,
    },
  });
}

// ── Presentation ────────────────────────────────────────────────────────────
// Shared with the admin UI through the API response, so the wording of an
// action lives in one place instead of being re-derived in the client.
const ACTION_LABELS: Record<string, string> = {
  'comment.delete': 'Deleted comment',
  'comment.hide': 'Hid comment',
  'comment.unhide': 'Restored comment',
  'post.unpublish': 'Unpublished post',
  'user.ban': 'Banned user',
  'user.unban': 'Unbanned user',
  'user.promote': 'Granted admin',
  'user.demote': 'Revoked admin',
  'user.delete': 'Deleted account',
  'report.resolve': 'Upheld report',
  'report.dismiss': 'Dismissed report',
  'feed.disable': 'Switched off feed',
  'feed.enable': 'Switched feed back on',
  'feed.delete': 'Deleted feed',
  'domain.block': 'Blocked domain',
  'domain.unblock': 'Unblocked domain',
  'frontpage.add': 'Put a feed on the front page',
  'frontpage.remove': 'Took a feed off the front page',
  // Personas came back (see the Persona model), so these four verbs are
  // written again. They survived the v1.28.0 removal for the same reason they
  // matter now: the rows outlive the feature, and an audit trail that renders
  // its own history as blank cells is worse than one carrying keys whose
  // feature has moved — the same bargain actionLabel's fallback makes below.
  'persona.create': 'Created persona',
  'persona.update': 'Edited persona',
  'persona.delete': 'Deleted persona',
  'persona.generate': 'Persona wrote',
  'task.create': 'Created AI task',
  'task.update': 'Edited AI task',
  'task.delete': 'Deleted AI task',
  'task.run': 'AI task ran',
  'task.rerun': 'Re-ran an AI job',
  'task.publish': 'Published generated explore',
  'model.pull': 'Downloaded a model',
  'model.purge': 'Deleted a downloaded model',
  'model.create': 'Added site model',
  'model.update': 'Edited site model',
  'model.delete': 'Removed site model',
  'host.add': 'Allowlisted a private host',
  'host.remove': 'Removed a private host',
};

export function actionLabel(action: string): string {
  // An unknown verb still renders legibly rather than as a blank cell — rows
  // written by an older build must survive a rename here.
  return ACTION_LABELS[action] ?? action;
}

// Whether an action destroyed something irreversibly, which the UI flags.
// Disabling a feed is not here on purpose: it is the reversible half of the
// pair, and flagging it the same as a delete would make the safe action look as
// alarming as the unsafe one.
export function isDestructive(action: string): boolean {
  return action === ADMIN_ACTIONS.commentDelete
    || action === ADMIN_ACTIONS.userDelete
    || action === ADMIN_ACTIONS.feedDelete
    // A local model delete takes gigabytes off the operator's disk and pulls
    // the model out from under whatever was configured to use it. Nothing in
    // Newt can put it back — only another multi-gigabyte download can.
    || action === ADMIN_ACTIONS.modelDelete
    // Retained so historical persona.delete rows still render as destructive.
    // That verb is no longer written; see ACTION_LABELS.
    || action === 'persona.delete';
}
