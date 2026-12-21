import type { ProfileLink } from './profileLinks';

/**
 * Settings → Account edits a copy of the profile and saves it in one go.
 *
 * Until v2.7.0 the account screen saved four different ways: the names and
 * email waited for "Save profile", while the photo, the cover and every link
 * went to the server the moment they were touched. A reader trying a cover on
 * had already published it, and a half-typed name sat unsaved beside a photo
 * that was not. One draft, one Save changes and one Discard make the screen
 * behave like a form, and the preview beside it shows the draft - which is the
 * point of having a preview.
 */
export interface ProfileDraft {
  firstName: string;
  lastName: string;
  email: string;
  avatar: string | null;
  coverTheme: string | null;
  coverImage: string | null;
  profileLinks: ProfileLink[];
}

export interface ProfileLike {
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  avatar: string | null;
  coverTheme: string | null;
  coverImage: string | null;
  profileLinks: ProfileLink[];
}

export function draftOf(p: ProfileLike): ProfileDraft {
  return {
    firstName: p.firstName ?? '',
    lastName: p.lastName ?? '',
    email: p.email ?? '',
    avatar: p.avatar,
    coverTheme: p.coverTheme,
    coverImage: p.coverImage,
    profileLinks: p.profileLinks ?? [],
  };
}

/**
 * The PATCH body that turns `base` into `draft`: only what changed, in the
 * account route's vocabulary (empty names and email are sent as null, the
 * way the route stores "none"). Whitespace at the ends of a name is not a
 * change worth saving.
 */
export function profilePatch(base: ProfileDraft, draft: ProfileDraft): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  for (const k of ['firstName', 'lastName', 'email'] as const) {
    if (draft[k].trim() !== base[k].trim()) patch[k] = draft[k].trim() || null;
  }
  for (const k of ['avatar', 'coverTheme', 'coverImage'] as const) {
    if (draft[k] !== base[k]) patch[k] = draft[k];
  }
  if (!sameLinks(base.profileLinks, draft.profileLinks)) patch.profileLinks = draft.profileLinks;
  return patch;
}

export function isDirty(base: ProfileDraft | null, draft: ProfileDraft | null): boolean {
  return !!base && !!draft && Object.keys(profilePatch(base, draft)).length > 0;
}

function sameLinks(a: ProfileLink[], b: ProfileLink[]): boolean {
  return a.length === b.length && a.every((l, i) => l.url === b[i].url && l.platform === b[i].platform);
}

/** Moves one link to another position - the drag handle's whole job. */
export function moveLink(links: ProfileLink[], from: number, to: number): ProfileLink[] {
  if (from === to || from < 0 || from >= links.length) return links;
  const next = links.slice();
  const [item] = next.splice(from, 1);
  next.splice(Math.max(0, Math.min(to, next.length)), 0, item);
  return next;
}
