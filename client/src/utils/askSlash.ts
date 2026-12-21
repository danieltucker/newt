// Ask's slash commands: what the composer understands, and which of them a
// half-typed draft still matches.
//
// The menu used to list all five whatever was typed, so "/sa" offered
// /schedule as readily as /saved, and nothing could be picked without the
// mouse. It narrows as you type now, and the page walks it with the arrow keys
// and takes the highlighted one on Enter or Tab - the way the editor's own
// slash menu behaves (see RichEditor), so the two boxes that answer to "/"
// answer the same way.
//
// /reference is listed but opens its own picker: it takes an argument (part of
// a headline), and the picker is where that argument gets typed. See
// utils/referenceCommand.

export type SlashId = 'reference' | 'saved' | 'folder' | 'today' | 'schedule';

export interface SlashCommand {
  id: SlashId;
  cmd: `/${SlashId}`;
  desc: string;
}

export const SLASH_COMMANDS: readonly SlashCommand[] = [
  { id: 'reference', cmd: '/reference', desc: 'Put one of your articles in front of it' },
  { id: 'saved', cmd: '/saved', desc: 'Ask across your reading list' },
  { id: 'folder', cmd: '/folder', desc: 'Limit to one folder' },
  { id: 'today', cmd: '/today', desc: 'Only what arrived today' },
  { id: 'schedule', cmd: '/schedule', desc: 'Run this ask every morning' },
];

/**
 * The commands a draft is in the middle of typing, or null when the draft is
 * not a command at all - which is the menu's open/closed state.
 *
 * A command is a slash at the very start with no space yet: "/sa" is one,
 * "what about /saved" is a question that mentions one, and "/saved " is a
 * command already finished. A draft that matches nothing closes the menu rather
 * than showing an empty one - "/2026 in review" is somebody's question.
 */
export function matchSlashCommands(draft: string): SlashCommand[] | null {
  if (!draft.startsWith('/') || /\s/.test(draft)) return null;
  const typed = draft.toLowerCase();
  const hits = SLASH_COMMANDS.filter(c => c.cmd.startsWith(typed));
  return hits.length > 0 ? hits : null;
}
