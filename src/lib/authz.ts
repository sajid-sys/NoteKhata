/**
 * Authorization rules for the Notes portal.
 *
 * Ownership model:
 *   - `ownerId === null` means "system / public". These are the seeded and
 *     migrated folders. Anyone signed in may contribute notes into them, but
 *     only an admin may rename, move or delete them.
 *   - `ownerId === user.uid` means the user's own private container.
 *   - Admins (ADMIN_EMAILS / ADMIN_UIDS) can manage everything.
 *
 * Browsing stays public (this is a shared study-notes portal); only writes are
 * gated.
 */
import { ForbiddenError } from "@/lib/errors";

export interface Actor {
  uid: string;
  email?: string;
  displayName?: string;
}

function splitConfig(value: string | undefined): string[] {
  return (value ?? "")
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
}

export function isAdmin(user: Actor | null | undefined): boolean {
  if (!user) return false;

  const emails = splitConfig(process.env.ADMIN_EMAILS);
  const uids = splitConfig(process.env.ADMIN_UIDS);

  if (emails.length === 0 && uids.length === 0) return false;

  const email = user.email?.trim().toLowerCase() ?? "";
  return (email !== "" && emails.includes(email)) || uids.includes(user.uid.toLowerCase());
}

/**
 * Rename / move / delete a folder or note.
 * Public (owner-less) resources are admin-only, otherwise owner or admin.
 */
export function canManageResource(
  ownerId: string | null | undefined,
  user: Actor | null | undefined
): boolean {
  if (!user) return false;
  if (!ownerId) return isAdmin(user);
  return ownerId === user.uid || isAdmin(user);
}

/**
 * Add a note to a folder, or nest a folder inside it.
 * Public (owner-less) folders accept contributions from any signed-in user.
 */
export function canContributeTo(
  ownerId: string | null | undefined,
  user: Actor | null | undefined
): boolean {
  if (!user) return false;
  if (!ownerId) return true;
  return ownerId === user.uid || isAdmin(user);
}

export function assertCanManage(
  ownerId: string | null | undefined,
  user: Actor | null | undefined,
  message = "You do not have permission to modify this item"
): void {
  if (!canManageResource(ownerId, user)) throw new ForbiddenError(message);
}

export function assertCanContribute(
  ownerId: string | null | undefined,
  user: Actor | null | undefined,
  message = "You do not have permission to add content to this folder"
): void {
  if (!canContributeTo(ownerId, user)) throw new ForbiddenError(message);
}
