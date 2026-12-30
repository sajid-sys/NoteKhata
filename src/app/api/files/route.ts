import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectToDatabase } from "@/lib/mongodb";
import DocFile from "@/lib/models/DocFile";
import Folder from "@/lib/models/Folder";
import type { IFolder } from "@/lib/models/Folder";
import { optionalAuth, verifyAuth } from "@/lib/auth";
import { canContributeTo, canManageResource, type Actor } from "@/lib/authz";
import { AppError, ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors";
import { errorResponse, fail, rateLimited } from "@/lib/api";
import {
  cleanSearch,
  escapeRegex,
  isValidResourceId,
  parsePagination,
  readJsonObject,
  requireText,
  validateFileFields,
} from "@/lib/validation";
import { isMongoConnectionError, readLocalFolders, type LocalFolderRecord } from "@/lib/localFolders";
import {
  createLocalFile,
  deleteLocalFile,
  readLocalFiles,
  updateLocalFile,
  type LocalFileRecord,
} from "@/lib/localFiles";

type FileLike = {
  _id?: unknown;
  id?: unknown;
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
  folderId?: unknown;
  ownerId?: string | null;
  createdAt?: unknown;
  updatedAt?: unknown;
};

function ownerOf(file: { ownerId?: string | null }): string | null {
  return typeof file.ownerId === "string" && file.ownerId ? file.ownerId : null;
}

function normalizeFile(file: FileLike, actor: Actor | null) {
  const ownerId = ownerOf(file);
  return {
    id: String(file.id ?? file._id),
    title: file.title,
    subject: file.subject,
    department: file.department,
    year: file.year,
    type: file.type,
    uploadedBy: file.uploadedBy,
    uploadDate: file.uploadDate,
    driveId: file.driveId,
    color: file.color,
    size: file.size,
    folderId: file.folderId ? String(file.folderId) : null,
    canManage: canManageResource(ownerId, actor),
    canContribute: canContributeTo(ownerId, actor),
    createdAt: file.createdAt,
    updatedAt: file.updatedAt,
  };
}

function normalizeLocalFile(file: LocalFileRecord, actor: Actor | null) {
  return normalizeFile(file as unknown as FileLike, actor);
}

// Helper to get breadcrumbs for files in search results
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

// Helper for local file breadcrumbs lookup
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

/**
 * `filesCount` is a derived value, so recompute it instead of trusting `$inc`
 * (which can go negative and drift when a write partially fails).
 */
async function syncFolderFilesCount(folderId: unknown): Promise<void> {
  if (!folderId) return;
  const id = String(folderId);
  if (!mongoose.Types.ObjectId.isValid(id)) return;
  const count = await DocFile.countDocuments({ folderId: id });
  await Folder.updateOne({ _id: id }, { $set: { filesCount: count } });
}

async function resolveMongoFolderId(
  folderId: string | null | undefined,
  actor: Actor,
  { allowCreate, subject, department, year, color }: {
    allowCreate: boolean;
    subject: string;
    department: string;
    year: string;
    color: string;
  }
): Promise<mongoose.Types.ObjectId> {
  if (folderId) {
    if (!mongoose.Types.ObjectId.isValid(folderId)) {
      throw new ValidationError("Folder not found");
    }
    const folder = await Folder.findById(folderId);
    if (!folder) throw new ValidationError("Folder not found");
    if (!canContributeTo(ownerOf(folder), actor)) {
      throw new ForbiddenError("You do not have permission to add notes to this folder");
    }
    return folder._id as mongoose.Types.ObjectId;
  }

  if (!allowCreate) throw new ValidationError("Folder not found");

  const existing = await Folder.findOne({
    name: subject,
    year,
    department,
    parent: null,
    $or: [{ ownerId: actor.uid }, { ownerId: null }],
  });
  if (existing) return existing._id as mongoose.Types.ObjectId;

  const created = await Folder.create({
    name: subject,
    year,
    department,
    color,
    filesCount: 0,
    parent: null,
    ownerId: actor.uid,
  });
  return created._id as mongoose.Types.ObjectId;
}

function requireFileId(value: unknown): string {
  const id = requireText(value, "id", 64);
  if (!isValidResourceId(id)) throw new NotFoundError("File not found");
  return id;
}

// ─── GET ──────────────────────────────────────────────────────────
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const folderId = searchParams.get("folderId"); // e.g. "null" or some ObjectId
  const search = cleanSearch(searchParams.get("search"));
  const { page, limit } = parsePagination(searchParams);
  const actor = await optionalAuth(request);

  try {
    await connectToDatabase();

    // folderId comes from the URL (/notes/files/:folderId) and may be malformed;
    // nothing can match it, so return an empty list instead of a 500.
    if (
      !search &&
      folderId &&
      folderId !== "null" &&
      !mongoose.Types.ObjectId.isValid(folderId)
    ) {
      return NextResponse.json({
        success: true,
        data: [],
        pagination: { page, limit, total: 0, totalPages: 0 },
      });
    }

    const query: Record<string, unknown> = {};
    if (search) {
      const pattern = { $regex: escapeRegex(search), $options: "i" };
      query.$or = [{ title: pattern }, { subject: pattern }, { uploadedBy: pattern }];
    } else if (folderId !== null) {
      query.folderId =
        folderId === "null" || !folderId ? null : new mongoose.Types.ObjectId(folderId);
    }

    const total = await DocFile.countDocuments(query);
    const files = await DocFile.find(query)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean();

    const normalized = await Promise.all(
      files.map(async (file) => {
        const item = normalizeFile(file as unknown as FileLike, actor);
        let breadcrumbs: { id: string; name: string }[] = [];
        if (file.folderId) {
          try {
            breadcrumbs = await getMongoBreadcrumbs(String(file.folderId));
          } catch (error) {
            console.error("[GET /api/files] breadcrumb lookup failed:", error);
          }
        }
        return { ...item, breadcrumbs };
      })
    );

    return NextResponse.json({
      success: true,
      data: normalized,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  } catch (error: unknown) {
    if (error instanceof AppError) return errorResponse("GET /api/files", error);

    if (isMongoConnectionError(error)) {
      const files = await readLocalFiles();

      let filtered = files;
      if (search) {
        const needle = search.toLowerCase();
        filtered = files.filter(
          (file) =>
            file.title.toLowerCase().includes(needle) ||
            file.subject.toLowerCase().includes(needle) ||
            file.uploadedBy.toLowerCase().includes(needle)
        );
      } else if (folderId !== null) {
        const targetFolder = folderId === "null" || !folderId ? null : folderId;
        filtered = files.filter((file) => (file.folderId ?? null) === targetFolder);
      }

      const total = filtered.length;
      const paginated = filtered.slice((page - 1) * limit, page * limit);
      const folders = await readLocalFolders();

      const normalized = paginated.map((file) => ({
        ...normalizeLocalFile(file, actor),
        breadcrumbs: file.folderId ? getLocalBreadcrumbs(file.folderId, folders) : [],
      }));

      return NextResponse.json({
        success: true,
        data: normalized,
        pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
      });
    }

    return errorResponse("GET /api/files", error);
  }
}

// ─── POST ─────────────────────────────────────────────────────────
export async function POST(request: NextRequest) {
  const user = await verifyAuth(request);
  if (!user) return fail("Unauthorized", 401);

  const limited = rateLimited(request, `files:write:${user.uid}`, { limit: 60 });
  if (limited) return limited;

  try {
    const body = await readJsonObject(request);
    const fields = validateFileFields(body);
    const title = fields.title!;
    const subject = fields.subject!;
    const department = fields.department!;
    const year = fields.year!;
    const type = fields.type!;
    const driveId = fields.driveId!;
    const color = fields.color!;
    const folderId = fields.folderId ?? null;
    const uploadedBy =
      user.displayName?.trim() || user.email?.trim() || "Anonymous Student";

    try {
      await connectToDatabase();

      const targetFolderId = await resolveMongoFolderId(folderId, user, {
        allowCreate: true,
        subject,
        department,
        year,
        color,
      });

      const newFile = await DocFile.create({
        title,
        subject,
        department,
        year,
        type,
        uploadedBy,
        uploadDate: new Date().toISOString().split("T")[0],
        driveId,
        color,
        folderId: targetFolderId,
        ownerId: user.uid,
        size: fields.size || "1.0 MB",
      });

      await syncFolderFilesCount(targetFolderId);

      return NextResponse.json(
        { success: true, data: normalizeFile(newFile.toObject() as unknown as FileLike, user) },
        { status: 201 }
      );
    } catch (error) {
      if (error instanceof AppError) return errorResponse("POST /api/files", error);

      if (isMongoConnectionError(error)) {
        const newFile = await createLocalFile(
          {
            title,
            subject,
            department,
            year,
            type,
            uploadedBy,
            driveId,
            color,
            size: fields.size,
            folderId,
            ownerId: user.uid,
          },
          user
        );
        return NextResponse.json(
          { success: true, data: normalizeLocalFile(newFile, user) },
          { status: 201 }
        );
      }

      return errorResponse("POST /api/files", error);
    }
  } catch (error) {
    return errorResponse("POST /api/files", error);
  }
}

// ─── PATCH ────────────────────────────────────────────────────────
export async function PATCH(request: NextRequest) {
  const user = await verifyAuth(request);
  if (!user) return fail("Unauthorized", 401);

  const limited = rateLimited(request, `files:write:${user.uid}`, { limit: 60 });
  if (limited) return limited;

  try {
    const body = await readJsonObject(request);
    const id = requireFileId(body.id);
    const fields = validateFileFields(body, { partial: true });
    if (Object.keys(fields).length === 0) {
      throw new ValidationError("No changes supplied");
    }

    try {
      await connectToDatabase();

      const file = await DocFile.findById(id);
      if (!file) throw new NotFoundError("File not found");
      if (!canManageResource(ownerOf(file), user)) {
        throw new ForbiddenError("You do not have permission to modify this note");
      }

      const previousFolderId = file.folderId ?? null;
      let nextFolderId = previousFolderId;

      if (fields.folderId !== undefined) {
        if (fields.folderId === null) {
          nextFolderId = null;
        } else {
          if (!mongoose.Types.ObjectId.isValid(fields.folderId)) {
            throw new ValidationError("Folder not found");
          }
          const target = await Folder.findById(fields.folderId);
          if (!target) throw new ValidationError("Folder not found");
          if (!canContributeTo(ownerOf(target), user)) {
            throw new ForbiddenError("You do not have permission to move a note into that folder");
          }
          nextFolderId = target._id as mongoose.Types.ObjectId;
        }
        file.folderId = nextFolderId;
      }

      if (fields.title !== undefined) file.title = fields.title;
      if (fields.subject !== undefined) file.subject = fields.subject;
      if (fields.department !== undefined) file.department = fields.department;
      if (fields.year !== undefined) file.year = fields.year;
      if (fields.type !== undefined) file.type = fields.type;
      if (fields.driveId !== undefined) file.driveId = fields.driveId;
      if (fields.color !== undefined) file.color = fields.color;
      if (fields.size !== undefined) file.size = fields.size;

      await file.save();

      if (String(previousFolderId ?? "") !== String(nextFolderId ?? "")) {
        await syncFolderFilesCount(previousFolderId);
        await syncFolderFilesCount(nextFolderId);
      }

      return NextResponse.json({
        success: true,
        data: normalizeFile(file.toObject() as unknown as FileLike, user),
      });
    } catch (error) {
      if (error instanceof AppError) return errorResponse("PATCH /api/files", error);

      if (isMongoConnectionError(error)) {
        const updated = await updateLocalFile({
          id,
          title: fields.title,
          subject: fields.subject,
          department: fields.department,
          year: fields.year,
          type: fields.type,
          driveId: fields.driveId,
          color: fields.color,
          size: fields.size,
          folderId: fields.folderId,
          actor: user,
        });

        if (!updated) throw new NotFoundError("File not found");
        return NextResponse.json({ success: true, data: normalizeLocalFile(updated, user) });
      }

      return errorResponse("PATCH /api/files", error);
    }
  } catch (error) {
    return errorResponse("PATCH /api/files", error);
  }
}

// ─── DELETE ───────────────────────────────────────────────────────
export async function DELETE(request: NextRequest) {
  const user = await verifyAuth(request);
  if (!user) return fail("Unauthorized", 401);

  const limited = rateLimited(request, `files:write:${user.uid}`, { limit: 60 });
  if (limited) return limited;

  try {
    const body = await readJsonObject(request);
    const id = requireFileId(body.id);

    try {
      await connectToDatabase();

      const file = await DocFile.findById(id);
      if (!file) throw new NotFoundError("File not found");
      if (!canManageResource(ownerOf(file), user)) {
        throw new ForbiddenError("You do not have permission to delete this note");
      }

      const folderId = file.folderId ?? null;
      await DocFile.findByIdAndDelete(id);
      await syncFolderFilesCount(folderId);

      return NextResponse.json({ success: true });
    } catch (error) {
      if (error instanceof AppError) return errorResponse("DELETE /api/files", error);

      if (isMongoConnectionError(error)) {
        const deleted = await deleteLocalFile(id, user);
        if (!deleted) throw new NotFoundError("File not found");
        return NextResponse.json({ success: true });
      }

      return errorResponse("DELETE /api/files", error);
    }
  } catch (error) {
    return errorResponse("DELETE /api/files", error);
  }
}
