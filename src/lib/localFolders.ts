import { randomUUID } from "crypto";
import path from "path";
import { readJsonArray, updateJsonArray, writeJsonArray } from "@/lib/localData";
import { canContributeTo, canManageResource, type Actor } from "@/lib/authz";
import { ConflictError, ForbiddenError } from "@/lib/errors";

export interface LocalFolderRecord {
  id: string;
  name: string;
  department: string;
  year: string;
  color: string;
  filesCount: number;
  parentId?: string | null;
  ownerId?: string | null; // Firebase user UID
  createdAt: string;
  updatedAt: string;
}

export interface LocalFolderInput {
  name: string;
  department: string;
  year: string;
  color: string;
  parentId?: string | null;
  ownerId?: string | null;
}

export interface LocalFolderUpdate {
  id: string;
  name?: string;
  department?: string;
  year?: string;
  color?: string;
  parentId?: string | null;
  actor: Actor;
}

const LOCAL_DATA_FILE = path.join(process.cwd(), ".data", "folders.json");
const LOCAL_FILES_FILE = path.join(process.cwd(), ".data", "files.json");

function nowIso(): string {
  return new Date().toISOString();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function normalizeFolderRecord(folder: unknown): LocalFolderRecord | null {
  if (!isRecord(folder) || typeof folder.name !== "string") {
    return null;
  }

  const now = nowIso();
  const parentId =
    typeof folder.parentId === "string" && folder.parentId.length > 0 ? folder.parentId : null;

  return {
    id: typeof folder.id === "string" ? folder.id : randomUUID(),
    name: folder.name,
    department: typeof folder.department === "string" ? folder.department : "CSE",
    year: typeof folder.year === "string" ? folder.year : "2nd Year",
    color: typeof folder.color === "string" ? folder.color : "blue",
    filesCount: typeof folder.filesCount === "number" ? folder.filesCount : 0,
    parentId,
    ownerId: typeof folder.ownerId === "string" ? folder.ownerId : null,
    createdAt: typeof folder.createdAt === "string" ? folder.createdAt : now,
    updatedAt: typeof folder.updatedAt === "string" ? folder.updatedAt : now,
  };
}

function normalizeFolders(raw: unknown[]): LocalFolderRecord[] {
  return raw
    .map(normalizeFolderRecord)
    .filter((folder): folder is LocalFolderRecord => folder !== null)
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
}

export function isMongoConnectionError(error: unknown) {
  if (!(error instanceof Error)) {
    return false;
  }

  // Never fall back to the local JSON store in production: on serverless
  // hosts the filesystem is read-only/ephemeral, and silently writing there
  // would lose data or diverge between instances.
  if (process.env.NODE_ENV === "production") {
    return false;
  }

  const message = `${error.name} ${error.message} ${String((error as { cause?: unknown }).cause ?? "")}`;
  return /ECONNREFUSED|querySrv|MongooseServerSelectionError|MongoNetworkError|Server selection timed out|ENOTFOUND|define the MONGODB_URI/i.test(
    message
  );
}

export async function readLocalFolders(): Promise<LocalFolderRecord[]> {
  const { runLocalMigration } = await import("./migration");
  try {
    await runLocalMigration();
  } catch (err) {
    console.error("Failed to run local migration in readLocalFolders:", err);
  }
  return normalizeFolders(await readJsonArray<unknown>(LOCAL_DATA_FILE, []));
}

/**
 * Detects if setting parentId of folderId to parentId would cause a circular reference.
 */
export function checkLocalFolderCycle(
  folderId: string,
  parentId: string | null,
  folders: LocalFolderRecord[]
): boolean {
  if (!parentId) return false;
  if (folderId === parentId) return true;

  let currentId: string | null = parentId;
  const visited = new Set<string>();

  while (currentId) {
    if (visited.has(currentId)) return true;
    visited.add(currentId);

    if (currentId === folderId) return true;

    const folder = folders.find((f) => f.id === currentId);
    if (!folder) break;
    currentId = folder.parentId ?? null;
  }

  return false;
}

/**
 * Returns all descendant IDs of a folder, including the folder ID itself.
 */
export function getDescendantFolderIds(folderId: string, folders: LocalFolderRecord[]): string[] {
  const ids = [folderId];
  let checkList = [folderId];

  while (checkList.length > 0) {
    const nextCheck: string[] = [];
    for (const id of checkList) {
      const children = folders.filter((f) => f.parentId === id);
      for (const child of children) {
        if (!ids.includes(child.id)) {
          ids.push(child.id);
          nextCheck.push(child.id);
        }
      }
    }
    checkList = nextCheck;
  }

  return ids;
}

function isDuplicateFolder(
  folders: LocalFolderRecord[],
  candidate: { name: string; year: string; department: string; parentId: string | null },
  excludeId?: string
): boolean {
  return folders.some(
    (folder) =>
      folder.id !== excludeId &&
      folder.name.toLowerCase() === candidate.name.toLowerCase() &&
      folder.year === candidate.year &&
      folder.department === candidate.department &&
      (folder.parentId ?? null) === candidate.parentId
  );
}

/**
 * Creates a folder. Rejects duplicate names within the same parent.
 */
export async function createLocalFolder(input: LocalFolderInput): Promise<LocalFolderRecord> {
  const now = nowIso();
  let created: LocalFolderRecord | null = null;

  await updateJsonArray<unknown>(LOCAL_DATA_FILE, [], (raw) => {
    const folders = normalizeFolders(raw);
    const candidate = {
      name: input.name.trim(),
      year: input.year,
      department: input.department,
      parentId: input.parentId ?? null,
    };

    if (isDuplicateFolder(folders, candidate)) {
      throw new ConflictError("A folder with this name already exists in this directory");
    }

    created = {
      id: randomUUID(),
      ...candidate,
      color: input.color,
      ownerId: input.ownerId ?? null,
      filesCount: 0,
      createdAt: now,
      updatedAt: now,
    };

    return [created, ...folders];
  });

  if (!created) throw new Error("Failed to create folder");
  return created;
}

/**
 * Finds a folder by name/year/department that the actor may contribute to,
 * creating it when missing. Used by file creation so a note always lands in
 * the folder whose counter it increments.
 */
export async function findOrCreateLocalFolder(
  input: LocalFolderInput,
  actor: Actor
): Promise<LocalFolderRecord> {
  const folders = await readLocalFolders();
  const name = input.name.trim().toLowerCase();
  const existing = folders.find(
    (folder) =>
      folder.name.toLowerCase() === name &&
      folder.year === input.year &&
      folder.department === input.department &&
      (folder.parentId ?? null) === (input.parentId ?? null)
  );

  if (existing) {
    if (!canContributeTo(existing.ownerId ?? null, actor)) {
      throw new ForbiddenError(
        "A folder with this name already exists and belongs to another user"
      );
    }
    return existing;
  }
  return createLocalFolder(input);
}

/**
 * Updates folder metadata. Only the owner or an admin may change a folder;
 * public (owner-less) folders are admin-only. The owner is never reassigned.
 */
export async function updateLocalFolder(input: LocalFolderUpdate): Promise<LocalFolderRecord | null> {
  const now = nowIso();
  let updated: LocalFolderRecord | null = null;

  await updateJsonArray<unknown>(LOCAL_DATA_FILE, [], (raw) => {
    const folders = normalizeFolders(raw);
    const index = folders.findIndex((folder) => folder.id === input.id);
    if (index < 0) return folders;

    const current = folders[index]!;
    if (!canManageResource(current.ownerId, input.actor)) {
      throw new ForbiddenError("You do not have permission to modify this folder");
    }

    const nextParentId =
      input.parentId !== undefined ? input.parentId : (current.parentId ?? null);

    if (nextParentId !== (current.parentId ?? null)) {
      if (checkLocalFolderCycle(current.id, nextParentId, folders)) {
        throw new ConflictError(
          "Cannot move a folder into itself or its descendants"
        );
      }
      if (nextParentId) {
        const parent = folders.find((folder) => folder.id === nextParentId);
        if (!parent) throw new ConflictError("Parent folder not found");
        if (!canContributeTo(parent.ownerId, input.actor)) {
          throw new ForbiddenError("You do not have permission to use that parent folder");
        }
      }
    }

    const next = {
      ...current,
      name: input.name?.trim() || current.name,
      department: input.department ?? current.department,
      year: input.year ?? current.year,
      color: input.color ?? current.color,
      parentId: nextParentId,
      updatedAt: now,
    };

    if (
      isDuplicateFolder(
        folders,
        {
          name: next.name,
          year: next.year,
          department: next.department,
          parentId: next.parentId ?? null,
        },
        current.id
      )
    ) {
      throw new ConflictError("A folder with this name already exists in this directory");
    }

    updated = next;
    folders[index] = next;
    return folders;
  });

  return updated;
}

/**
 * Deletes a folder and all of its descendants (and every note inside them).
 * Only the owner or an admin may delete; public folders are admin-only.
 */
export async function deleteLocalFolder(id: string, actor: Actor): Promise<boolean> {
  let idsToDelete: string[] = [];

  await updateJsonArray<unknown>(LOCAL_DATA_FILE, [], (raw) => {
    const folders = normalizeFolders(raw);
    const folder = folders.find((item) => item.id === id);
    if (!folder) return folders;

    if (!canManageResource(folder.ownerId, actor)) {
      throw new ForbiddenError("You do not have permission to delete this folder");
    }

    idsToDelete = getDescendantFolderIds(id, folders);
    return folders.filter((item) => !idsToDelete.includes(item.id));
  });

  if (idsToDelete.length === 0) return false;

  // Clean up notes that lived in the deleted folders. This is a separate lock
  // acquisition to keep lock ordering deterministic (folders, then files).
  await updateJsonArray<unknown>(LOCAL_FILES_FILE, [], (files) =>
    files.filter((file) => {
      const folderId =
        typeof (file as { folderId?: unknown }).folderId === "string"
          ? (file as { folderId: string }).folderId
          : null;
      return !folderId || !idsToDelete.includes(folderId);
    })
  );

  return true;
}

/**
 * Adjusts a folder's note counter by id. Never goes below zero.
 */
export async function adjustLocalFolderFilesCount(
  folderId: string,
  delta: number
): Promise<void> {
  await updateJsonArray<unknown>(LOCAL_DATA_FILE, [], (raw) => {
    const folders = normalizeFolders(raw);
    const index = folders.findIndex((folder) => folder.id === folderId);
    if (index < 0) return folders;

    const folder = folders[index]!;
    folders[index] = {
      ...folder,
      filesCount: Math.max(0, folder.filesCount + delta),
      updatedAt: nowIso(),
    };
    return folders;
  });
}

/**
 * Replaces a folder record verbatim; used by the one-time migration.
 */
export async function writeLocalFolders(folders: LocalFolderRecord[]): Promise<void> {
  await writeJsonArray(LOCAL_DATA_FILE, folders);
}
