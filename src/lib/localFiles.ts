import { randomUUID } from "crypto";
import path from "path";
import { readJsonArray, updateJsonArray } from "@/lib/localData";
import {
  adjustLocalFolderFilesCount,
  findOrCreateLocalFolder,
  readLocalFolders,
} from "@/lib/localFolders";
import { canContributeTo, canManageResource, type Actor } from "@/lib/authz";
import { ForbiddenError, ValidationError } from "@/lib/errors";

export type LocalFileRecord = {
  id: string;
  title: string;
  subject: string;
  department: string;
  year: string;
  type: string;
  uploadedBy: string;
  uploadDate: string;
  driveId: string;
  color: string;
  size?: string;
  folderId?: string | null;
  ownerId?: string | null; // Firebase user UID
  createdAt: string;
  updatedAt: string;
};

export type FileInput = {
  title: string;
  subject: string;
  department: string;
  year: string;
  type: string;
  uploadedBy: string;
  driveId: string;
  color: string;
  size?: string;
  folderId?: string | null;
  ownerId?: string | null;
};

export type FileUpdate = {
  id: string;
  title?: string;
  subject?: string;
  department?: string;
  year?: string;
  type?: string;
  driveId?: string;
  color?: string;
  size?: string;
  folderId?: string | null;
  actor: Actor;
};

const FILE_PATH = path.join(process.cwd(), ".data", "files.json");

function normalizeFile(value: unknown): LocalFileRecord | null {
  if (!value || typeof value !== "object") return null;
  const file = value as Record<string, unknown>;
  if (typeof file.title !== "string" || typeof file.subject !== "string") return null;

  const now = new Date().toISOString();
  return {
    id: typeof file.id === "string" ? file.id : randomUUID(),
    title: file.title,
    subject: file.subject,
    department: typeof file.department === "string" ? file.department : "CSE",
    year: typeof file.year === "string" ? file.year : "2nd Year",
    type: typeof file.type === "string" ? file.type : "Notes",
    uploadedBy: typeof file.uploadedBy === "string" ? file.uploadedBy : "Anonymous Student",
    uploadDate: typeof file.uploadDate === "string" ? file.uploadDate : now.slice(0, 10),
    driveId: typeof file.driveId === "string" ? file.driveId : "",
    color: typeof file.color === "string" ? file.color : "blue",
    size: typeof file.size === "string" ? file.size : undefined,
    folderId: typeof file.folderId === "string" ? file.folderId : null,
    ownerId: typeof file.ownerId === "string" ? file.ownerId : null,
    createdAt: typeof file.createdAt === "string" ? file.createdAt : now,
    updatedAt: typeof file.updatedAt === "string" ? file.updatedAt : now,
  };
}

function normalizeFiles(raw: unknown[]): LocalFileRecord[] {
  return raw
    .map(normalizeFile)
    .filter((file): file is LocalFileRecord => file !== null)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function readLocalFiles(): Promise<LocalFileRecord[]> {
  const { runLocalMigration } = await import("./migration");
  try {
    await runLocalMigration();
  } catch (err) {
    console.error("Failed to run local migration in readLocalFiles:", err);
  }
  return normalizeFiles(await readJsonArray<unknown>(FILE_PATH, []));
}

/**
 * Resolves the destination folder and verifies the actor may add content to it.
 * Returns the folder id so the note and the folder counter stay in sync.
 */
async function resolveTargetFolder(
  input: { subject: string; department: string; year: string; color: string; folderId?: string | null; ownerId?: string | null },
  actor: Actor
): Promise<string> {
  const folders = await readLocalFolders();

  if (input.folderId) {
    const folder = folders.find((item) => item.id === input.folderId);
    if (!folder) throw new ValidationError("Folder not found");
    if (!canContributeTo(folder.ownerId, actor)) {
      throw new ForbiddenError("You do not have permission to add notes to this folder");
    }
    return folder.id;
  }

  const folder = await findOrCreateLocalFolder(
    {
      name: input.subject,
      department: input.department,
      year: input.year,
      color: input.color,
      parentId: null,
      ownerId: input.ownerId ?? actor.uid,
    },
    actor
  );
  return folder.id;
}

/**
 * Creates a note and links it to a real folder. The previous implementation
 * incremented a matching folder's counter but left the note at the root
 * (`folderId: null`), so the two could never agree.
 */
export async function createLocalFile(input: FileInput, actor: Actor): Promise<LocalFileRecord> {
  const now = new Date().toISOString();

  const folderId = await resolveTargetFolder(input, actor);

  const file: LocalFileRecord = {
    id: randomUUID(),
    title: input.title,
    subject: input.subject.trim(),
    department: input.department,
    year: input.year,
    type: input.type,
    uploadedBy: input.uploadedBy,
    uploadDate: now.slice(0, 10),
    driveId: input.driveId,
    color: input.color,
    size: input.size || "1.0 MB",
    folderId,
    ownerId: input.ownerId ?? null,
    createdAt: now,
    updatedAt: now,
  };

  await updateJsonArray<unknown>(FILE_PATH, [], (raw) => [file, ...normalizeFiles(raw)]);
  await adjustLocalFolderFilesCount(folderId, 1);
  return file;
}

/**
 * Updates a note. Only the owner or an admin may edit it; moving it requires
 * permission on the destination folder. Ownership is never reassigned.
 */
export async function updateLocalFile(input: FileUpdate): Promise<LocalFileRecord | null> {
  const now = new Date().toISOString();

  // Validate the destination before touching the file.
  if (input.folderId !== undefined && input.folderId !== null) {
    const folders = await readLocalFolders();
    const target = folders.find((folder) => folder.id === input.folderId);
    if (!target) throw new ValidationError("Folder not found");
    if (!canContributeTo(target.ownerId, input.actor)) {
      throw new ForbiddenError("You do not have permission to move a note into that folder");
    }
  }

  let updated: LocalFileRecord | null = null;
  let previousFolderId: string | null = null;
  let nextFolderId: string | null = null;

  await updateJsonArray<unknown>(FILE_PATH, [], (raw) => {
    const files = normalizeFiles(raw);
    const index = files.findIndex((file) => file.id === input.id);
    if (index < 0) return files;

    const current = files[index]!;
    if (!canManageResource(current.ownerId, input.actor)) {
      throw new ForbiddenError("You do not have permission to modify this note");
    }

    const targetFolderId =
      input.folderId !== undefined ? input.folderId : (current.folderId ?? null);

    previousFolderId = current.folderId ?? null;
    nextFolderId = targetFolderId;

    updated = {
      ...current,
      title: input.title ?? current.title,
      subject: input.subject ?? current.subject,
      department: input.department ?? current.department,
      year: input.year ?? current.year,
      type: input.type ?? current.type,
      driveId: input.driveId ?? current.driveId,
      color: input.color ?? current.color,
      size: input.size ?? current.size,
      folderId: targetFolderId,
      updatedAt: now,
    };

    files[index] = updated;
    return files;
  });

  if (!updated) return null;

  if (previousFolderId !== nextFolderId) {
    if (previousFolderId) await adjustLocalFolderFilesCount(previousFolderId, -1);
    if (nextFolderId) await adjustLocalFolderFilesCount(nextFolderId, 1);
  }

  return updated;
}

/**
 * Deletes a note and decrements its folder counter. Owner or admin only.
 */
export async function deleteLocalFile(id: string, actor: Actor): Promise<boolean> {
  let removed = false;
  let folderId: string | null = null;

  await updateJsonArray<unknown>(FILE_PATH, [], (raw) => {
    const files = normalizeFiles(raw);
    const index = files.findIndex((file) => file.id === id);
    if (index < 0) return files;

    const file = files[index]!;
    if (!canManageResource(file.ownerId, actor)) {
      throw new ForbiddenError("You do not have permission to delete this note");
    }

    removed = true;
    folderId = file.folderId ?? null;
    files.splice(index, 1);
    return files;
  });

  if (!removed) return false;
  if (folderId) await adjustLocalFolderFilesCount(folderId, -1);
  return true;
}
