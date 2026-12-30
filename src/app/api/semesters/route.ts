/**
 * app/api/semesters/route.ts
 * REST API for Semester documents in MongoDB.
 *
 * GET    /api/semesters         — list all semesters (public)
 * GET    /api/semesters?label=  — get one semester by label
 * POST   /api/semesters         — create a semester (signed in)
 * PATCH  /api/semesters         — edit a semester (admin)
 * DELETE /api/semesters         — delete a semester (admin)
 */

import { NextRequest, NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/mongodb";
import Semester from "@/lib/models/Semester";
import { isMongoConnectionError } from "@/lib/localFolders";
import { deleteLocalSemester, readLocalSemesters, upsertLocalSemester } from "@/lib/localSemesters";
import { verifyAuth } from "@/lib/auth";
import { isAdmin } from "@/lib/authz";
import { AppError, ForbiddenError, NotFoundError } from "@/lib/errors";
import { errorResponse, fail, rateLimited } from "@/lib/api";
import { readJsonObject, requireText, validateSemesterFields } from "@/lib/validation";

// ─── GET ──────────────────────────────────────────────────────────
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const label = searchParams.get("label");

  try {
    await connectToDatabase();

    if (label) {
      const semester = await Semester.findOne({ label }).lean();
      if (!semester) {
        return NextResponse.json(
          { success: false, error: "Semester not found" },
          { status: 404 }
        );
      }
      return NextResponse.json({ success: true, data: semester });
    }

    const semesters = await Semester.find({}).sort({ semNumber: 1 }).lean();
    return NextResponse.json({ success: true, data: semesters });
  } catch (error) {
    if (isMongoConnectionError(error)) {
      const semesters = await readLocalSemesters();

      if (label) {
        const semester = semesters.find((item) => item.label === label);
        if (!semester) {
          return NextResponse.json(
            { success: false, error: "Semester not found" },
            { status: 404 }
          );
        }
        return NextResponse.json({ success: true, data: semester });
      }

      return NextResponse.json({ success: true, data: semesters });
    }

    return errorResponse("GET /api/semesters", error);
  }
}

// ─── POST ─────────────────────────────────────────────────────────
export async function POST(request: NextRequest) {
  const user = await verifyAuth(request);
  if (!user) return fail("Unauthorized", 401);

  const limited = rateLimited(request, `catalog:write:${user.uid}`, { limit: 120 });
  if (limited) return limited;

  try {
    const body = await readJsonObject(request);
    const fields = validateSemesterFields(body);

    try {
      await connectToDatabase();

      const existing = await Semester.findOne({ label: fields.label });

      if (existing) {
        const unchanged =
          existing.year === fields.year && existing.semNumber === fields.semNumber;

        if (!isAdmin(user) && !unchanged) {
          throw new ForbiddenError(
            "This semester already exists. Ask an administrator to change it."
          );
        }

        existing.year = fields.year;
        existing.semNumber = fields.semNumber;
        await existing.save();

        return NextResponse.json({ success: true, data: existing });
      }

      const semester = await Semester.create(fields);
      return NextResponse.json({ success: true, data: semester }, { status: 201 });
    } catch (error) {
      if (error instanceof AppError) return errorResponse("POST /api/semesters", error);

      if (isMongoConnectionError(error)) {
        const current = await readLocalSemesters();
        const existing = current.find((semester) => semester.label === fields.label);

        if (
          existing &&
          !isAdmin(user) &&
          (existing.year !== fields.year || existing.semNumber !== fields.semNumber)
        ) {
          throw new ForbiddenError(
            "This semester already exists. Ask an administrator to change it."
          );
        }

        const semester = await upsertLocalSemester(fields);
        return NextResponse.json(
          { success: true, data: semester },
          { status: existing ? 200 : 201 }
        );
      }

      return errorResponse("POST /api/semesters", error);
    }
  } catch (error) {
    return errorResponse("POST /api/semesters", error);
  }
}

// ─── PATCH ────────────────────────────────────────────────────────
export async function PATCH(request: NextRequest) {
  const user = await verifyAuth(request);
  if (!user) return fail("Unauthorized", 401);

  const limited = rateLimited(request, `catalog:write:${user.uid}`, { limit: 120 });
  if (limited) return limited;
  if (!isAdmin(user)) return fail("Only an administrator can edit semesters", 403);

  try {
    const body = await readJsonObject(request);
    const id = requireText(body.id, "id", 64);

    try {
      await connectToDatabase();
      const semester = await Semester.findById(id);
      if (!semester) throw new NotFoundError("Semester not found");

      const parsed = validateSemesterFields({
        label: typeof body.label === "string" ? body.label : semester.label,
        year: typeof body.year === "string" ? body.year : semester.year,
        semNumber:
          typeof body.semNumber === "number" ? body.semNumber : semester.semNumber,
      });

      semester.label = parsed.label;
      semester.year = parsed.year;
      semester.semNumber = parsed.semNumber;
      await semester.save();

      return NextResponse.json({ success: true, data: semester });
    } catch (error) {
      if (error instanceof AppError) return errorResponse("PATCH /api/semesters", error);
      if (isMongoConnectionError(error)) {
        const current = await readLocalSemesters();
        const existing = current.find((semester) => semester.id === id);
        if (!existing) throw new NotFoundError("Semester not found");

        const parsed = validateSemesterFields({
          label: typeof body.label === "string" ? body.label : existing.label,
          year: typeof body.year === "string" ? body.year : existing.year,
          semNumber:
            typeof body.semNumber === "number" ? body.semNumber : existing.semNumber,
        });

        const semester = await upsertLocalSemester(parsed);
        return NextResponse.json({ success: true, data: semester });
      }
      return errorResponse("PATCH /api/semesters", error);
    }
  } catch (error) {
    return errorResponse("PATCH /api/semesters", error);
  }
}

// ─── DELETE ───────────────────────────────────────────────────────
export async function DELETE(request: NextRequest) {
  const user = await verifyAuth(request);
  if (!user) return fail("Unauthorized", 401);

  const limited = rateLimited(request, `catalog:write:${user.uid}`, { limit: 120 });
  if (limited) return limited;
  if (!isAdmin(user)) return fail("Only an administrator can delete semesters", 403);

  try {
    const body = await readJsonObject(request);
    const id = requireText(body.id, "id", 64);

    try {
      await connectToDatabase();
      const deleted = await Semester.findByIdAndDelete(id);
      if (!deleted) throw new NotFoundError("Semester not found");
      return NextResponse.json({ success: true });
    } catch (error) {
      if (error instanceof AppError) return errorResponse("DELETE /api/semesters", error);
      if (isMongoConnectionError(error)) {
        const deleted = await deleteLocalSemester(id);
        if (!deleted) throw new NotFoundError("Semester not found");
        return NextResponse.json({ success: true });
      }
      return errorResponse("DELETE /api/semesters", error);
    }
  } catch (error) {
    return errorResponse("DELETE /api/semesters", error);
  }
}
