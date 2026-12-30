import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectToDatabase } from "@/lib/mongodb";
import Folder from "@/lib/models/Folder";
import type { IFolder } from "@/lib/models/Folder";
import DocFile from "@/lib/models/DocFile";
import { optionalAuth, verifyAuth } from "@/lib/auth";
import { canContributeTo, canManageResource, type Actor } from "@/lib/authz";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
  AppError,
} from "@/lib/errors";
import { errorResponse, fail, rateLimited } from "@/lib/api";
import {
  cleanSearch,
  escapeRegex,
  isValidResourceId,
  parsePagination,
  readJsonObject,
  requireText,
  validateFolderFields,
} from "@/lib/validation";
import {
  createLocalFolder,
  deleteLocalFolder,
  isMongoConnectionError,
  readLocalFolders,
  updateLocalFolder,
  type LocalFolderRecord,
} from "@/lib/localFolders";

type FolderLike = {
  _id?: unknown;
  id?: unknown;
  name: string;
  department: string;
  year: string;
  color: string;
  parent?: unknown;
  parentId?: string | null;
  ownerId?: string | null;
  filesCount?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
};

function ownerOf(folder: { ownerId?: string | null }): string | null {
  return typeof folder.ownerId === "string" && folder.ownerId ? folder.ownerId : null;
}

function normalizeFolder(folder: FolderLike, actor: Actor | null) {
  const ownerId = ownerOf(folder);
  return {
    id: String(folder.id ?? folder._id),
    name: folder.name,
    department: folder.department,
    year: folder.year,
    color: folder.color,
    parentId: folder.parent ? String(folder.parent) : (folder.parentId ?? null),
    filesCount: folder.filesCount ?? 0,
    canManage: canManageResource(ownerId, actor),
    canContribute: canContributeTo(ownerId, actor),
    createdAt: folder.createdAt,
    updatedAt: folder.updatedAt,
  };
}

function normalizeLocalFolder(folder: LocalFolderRecord, actor: Actor | null) {
  return normalizeFolder(
    {
      ...folder,
      parentId: folder.parentId ?? null,
    },
    actor
  );
}

// ─── BREADCRUMBS ──────────────────────────────────────────────────
async function getMongoBreadcrumbs(folderId: string): Promise<{ id: string; name: string }[]> {
  const crumbs: { id: string; name: string }[] = [];
  let currentId: string | null = folderId;
  const visited = new Set<string>();

  while (currentId && !visited.has(currentId) && visited.size < 100) {
    visited.add(currentId);
    if (!mongoose.Types.ObjectId.isValid(currentId)) break;
    const folder = (await Folder.findById(currentId).lean()) as
      | (IFolder & { _id: mongoose.Types.ObjectId })
      | null;
    if (!folder) break;
    crumbs.unshift({ id: String(folder._id), name: folder.name });
    currentId = folder.parent ? String(folder.parent) : null;
  }

  return crumbs;
}

function getLocalBreadcrumbs(
  folderId: string,
  folders: LocalFolderRecord[]
): { id: string; name: string }[] {
  const crumbs: { id: string; name: string }[] = [];
  let currentId: string | null = folderId;
  const visited = new Set<string>();

  while (currentId && !visited.has(currentId) && visited.size < 100) {
    visited.add(currentId);
    const folder = folders.find((f) => f.id === currentId);
    if (!folder) break;
    crumbs.unshift({ id: folder.id, name: folder.name });
    currentId = folder.parentId ?? null;
  }

  return crumbs;
}

// ─── CYCLE / DESTINATION HELPERS ──────────────────────────────────
async function checkMongoFolderCycle(folderId: string, parentId: string | null): Promise<boolean> {
  if (!parentId) return false;
  if (folderId === parentId) return true;

  let currentId: string | null = parentId;
  const visited = new Set<string>();

  while (currentId && visited.size < 100) {
    if (visited.has(currentId)) return true;
    visited.add(currentId);
    if (currentId === folderId) return true;
    if (!mongoose.Types.ObjectId.isValid(currentId)) break;
    const folder = (await Folder.findById(currentId).lean()) as
      | (IFolder & { _id: mongoose.Types.ObjectId })
      | null;
    if (!folder) break;
    currentId = folder.parent ? String(folder.parent) : null;
  }

  return false;
}

async function resolveMongoParentId(
  parentId: string | null,
  actor: Actor
): Promise<mongoose.Types.ObjectId | null> {
  if (!parentId) return null;
  if (!mongoose.Types.ObjectId.isValid(parentId)) {
    throw new ValidationError("Parent folder not found");
  }
  const parent = await Folder.findById(parentId);
  if (!parent) throw new ValidationError("Parent folder not found");
  if (!canContributeTo(ownerOf(parent), actor)) {
    throw new ForbiddenError("You do not have permission to use that parent folder");
  }
  return parent._id as mongoose.Types.ObjectId;
}

function resolveLocalParentId(
  parentId: string | null,
  folders: LocalFolderRecord[],
  actor: Actor
): string | null {
  if (!parentId) return null;
  const parent = folders.find((folder) => folder.id === parentId);
  if (!parent) throw new ValidationError("Parent folder not found");
  if (!canContributeTo(parent.ownerId ?? null, actor)) {
    throw new ForbiddenError("You do not have permission to use that parent folder");
  }
  return parent.id;
}

async function assertMongoDuplicate(input: {
  name: string;
  department: string;
  year: string;
  parent: mongoose.Types.ObjectId | null;
  excludeId?: string;
}): Promise<void> {
  const query: Record<string, unknown> = {
    name: input.name,
    department: input.department,
    year: input.year,
    parent: input.parent,
  };
  if (input.excludeId) query._id = { $ne: input.excludeId };

  const duplicate = await Folder.findOne(query).lean();
  if (duplicate) {
    throw new ConflictError("A folder with this name already exists in this directory");
  }
}

async function getMongoDescendantIds(folderId: string): Promise<string[]> {
  const ids: string[] = [folderId];
  let checkList: string[] = [folderId];

  while (checkList.length > 0 && ids.length < 5_000) {
    const nextCheck: string[] = [];
    for (const id of checkList) {
      if (!mongoose.Types.ObjectId.isValid(id)) continue;
      const children = await Folder.find({ parent: id }).lean();
      for (const child of children) {
        const childIdStr = String(child._id);
        if (!ids.includes(childIdStr)) {
          ids.push(childIdStr);
          nextCheck.push(childIdStr);
        }
      }
    }
    checkList = nextCheck;
  }

  return ids;
}

function requireFolderId(value: unknown): string {
  const id = requireText(value, "id", 64);
  if (!isValidResourceId(id)) throw new NotFoundError("Folder not found");
  return id;
}

// ─── GET ──────────────────────────────────────────────────────────
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const parentId = searchParams.get("parentId");
  const search = cleanSearch(searchParams.get("search"));
  const { page, limit } = parsePagination(searchParams);
  const actor = await optionalAuth(request);

  try {
    await connectToDatabase();

    // A malformed id can never match a folder: answer with an empty directory
    // instead of letting `new ObjectId()` throw.
    if (
      !search &&
      parentId &&
      parentId !== "null" &&
      !mongoose.Types.ObjectId.isValid(parentId)
    ) {
      return NextResponse.json({
        success: true,
        data: [],
        breadcrumbs: [],
        pagination: { page, limit, total: 0, totalPages: 0 },
      });
    }

    const query: Record<string, unknown> = {};
    if (search) {
      query.name = { $regex: escapeRegex(search), $options: "i" };
    } else if (parentId !== null) {
      query.parent = parentId === "null" || !parentId ? null : new mongoose.Types.ObjectId(parentId);
    }

    const total = await Folder.countDocuments(query);
    const folders = await Folder.find(query)
      .sort({ updatedAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean();

    const breadcrumbs =
      parentId && parentId !== "null" && mongoose.Types.ObjectId.isValid(parentId)
        ? await getMongoBreadcrumbs(parentId)
        : [];

    return NextResponse.json({
      success: true,
      data: folders.map((folder) => normalizeFolder(folder as FolderLike, actor)),
      breadcrumbs,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  } catch (error: unknown) {
    if (error instanceof AppError) return errorResponse("GET /api/folders", error);

    if (isMongoConnectionError(error)) {
      const folders = await readLocalFolders();

      let filtered = folders;
      if (search) {
        const needle = search.toLowerCase();
        filtered = folders.filter((folder) => folder.name.toLowerCase().includes(needle));
      } else if (parentId !== null) {
        const targetParent = parentId === "null" || !parentId ? null : parentId;
        filtered = folders.filter((folder) => (folder.parentId ?? null) === targetParent);
      }

      const total = filtered.length;
      const paginated = filtered.slice((page - 1) * limit, page * limit);
      const breadcrumbs =
        parentId && parentId !== "null" ? getLocalBreadcrumbs(parentId, folders) : [];

      return NextResponse.json({
        success: true,
        data: paginated.map((folder) => normalizeLocalFolder(folder, actor)),
        breadcrumbs,
        pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
      });
    }

    return errorResponse("GET /api/folders", error);
  }
}

// ─── POST ─────────────────────────────────────────────────────────
export async function POST(request: NextRequest) {
  const user = await verifyAuth(request);
  if (!user) return fail("Unauthorized", 401);

  const limited = rateLimited(request, `folders:write:${user.uid}`, { limit: 60 });
  if (limited) return limited;

  try {
    const body = await readJsonObject(request);
    const fields = validateFolderFields(body);
    const name = fields.name!;
    const department = fields.department!;
    const year = fields.year!;
    const color = fields.color!;
    const parentId = fields.parentId ?? null;

    try {
      await connectToDatabase();
      const parent = await resolveMongoParentId(parentId, user);
      await assertMongoDuplicate({ name, department, year, parent });

      const folder = await Folder.create({
        name,
        department,
        year,
        color,
        parent,
        ownerId: user.uid,
      });

      return NextResponse.json(
        { success: true, data: normalizeFolder(folder.toObject() as FolderLike, user) },
        { status: 201 }
      );
    } catch (error) {
      if (error instanceof AppError) return errorResponse("POST /api/folders", error);

      if (isMongoConnectionError(error)) {
        const parent = resolveLocalParentId(parentId, await readLocalFolders(), user);
        const folder = await createLocalFolder({
          name,
          department,
          year,
          color,
          parentId: parent,
          ownerId: user.uid,
        });
        return NextResponse.json(
          { success: true, data: normalizeLocalFolder(folder, user) },
          { status: 201 }
        );
      }

      return errorResponse("POST /api/folders", error);
    }
  } catch (error) {
    return errorResponse("POST /api/folders", error);
  }
}

// ─── PATCH ────────────────────────────────────────────────────────
export async function PATCH(request: NextRequest) {
  const user = await verifyAuth(request);
  if (!user) return fail("Unauthorized", 401);

  const limited = rateLimited(request, `folders:write:${user.uid}`, { limit: 60 });
  if (limited) return limited;

  try {
    const body = await readJsonObject(request);
    const id = requireFolderId(body.id);
    const fields = validateFolderFields(body, { partial: true });
    if (Object.keys(fields).length === 0) {
      throw new ValidationError("No changes supplied");
    }

    try {
      await connectToDatabase();
      const folder = await Folder.findById(id);
      if (!folder) throw new NotFoundError("Folder not found");
      if (!canManageResource(ownerOf(folder), user)) {
        throw new ForbiddenError("You do not have permission to modify this folder");
      }

      const nextParent =
        fields.parentId !== undefined
          ? await resolveMongoParentId(fields.parentId, user)
          : ((folder.parent as mongoose.Types.ObjectId | null) ?? null);

      if (
        fields.parentId !== undefined &&
        String(nextParent ?? "") !== String(folder.parent ?? "") &&
        (await checkMongoFolderCycle(id, fields.parentId ?? null))
      ) {
        throw new ConflictError("Cannot move a folder into itself or its descendants");
      }

      const nextName = fields.name ?? folder.name;
      const nextDepartment = fields.department ?? folder.department;
      const nextYear = fields.year ?? folder.year;

      await assertMongoDuplicate({
        name: nextName,
        department: nextDepartment,
        year: nextYear,
        parent: nextParent,
        excludeId: id,
      });

      if (fields.name !== undefined) folder.name = fields.name;
      if (fields.department !== undefined) folder.department = fields.department;
      if (fields.year !== undefined) folder.year = fields.year;
      if (fields.color !== undefined) folder.color = fields.color;
      if (fields.parentId !== undefined) folder.parent = nextParent;

      await folder.save();
      return NextResponse.json({
        success: true,
        data: normalizeFolder(folder.toObject() as FolderLike, user),
      });
    } catch (error) {
      if (error instanceof AppError) return errorResponse("PATCH /api/folders", error);

      if (isMongoConnectionError(error)) {
        const folder = await updateLocalFolder({
          id,
          name: fields.name,
          department: fields.department,
          year: fields.year,
          color: fields.color,
          parentId: fields.parentId,
          actor: user,
        });
        if (!folder) throw new NotFoundError("Folder not found");
        return NextResponse.json({ success: true, data: normalizeLocalFolder(folder, user) });
      }

      return errorResponse("PATCH /api/folders", error);
    }
  } catch (error) {
    return errorResponse("PATCH /api/folders", error);
  }
}

// ─── DELETE ───────────────────────────────────────────────────────
export async function DELETE(request: NextRequest) {
  const user = await verifyAuth(request);
  if (!user) return fail("Unauthorized", 401);

  const limited = rateLimited(request, `folders:write:${user.uid}`, { limit: 60 });
  if (limited) return limited;

  try {
    const body = await readJsonObject(request);
    const id = requireFolderId(body.id);

    try {
      await connectToDatabase();
      const folder = await Folder.findById(id);
      if (!folder) throw new NotFoundError("Folder not found");
      if (!canManageResource(ownerOf(folder), user)) {
        throw new ForbiddenError("You do not have permission to delete this folder");
      }

      const idsToDelete = await getMongoDescendantIds(id);

      let session: mongoose.ClientSession | null = null;
      try {
        session = await mongoose.startSession();
        session.startTransaction();
        await Folder.deleteMany({ _id: { $in: idsToDelete } }).session(session);
        await DocFile.deleteMany({ folderId: { $in: idsToDelete } }).session(session);
        await session.commitTransaction();
      } catch (txnError) {
        if (session?.inTransaction()) await session.abortTransaction().catch(() => undefined);
        console.warn(
          "[DELETE /api/folders] Transaction failed. Falling back to non-transaction deletes.",
          txnError
        );
        await Folder.deleteMany({ _id: { $in: idsToDelete } });
        await DocFile.deleteMany({ folderId: { $in: idsToDelete } });
      } finally {
        if (session) await session.endSession();
      }

      return NextResponse.json({ success: true });
    } catch (error) {
      if (error instanceof AppError) return errorResponse("DELETE /api/folders", error);

      if (isMongoConnectionError(error)) {
        const deleted = await deleteLocalFolder(id, user);
        if (!deleted) throw new NotFoundError("Folder not found");
        return NextResponse.json({ success: true });
      }

      return errorResponse("DELETE /api/folders", error);
    }
  } catch (error) {
    return errorResponse("DELETE /api/folders", error);
  }
}
