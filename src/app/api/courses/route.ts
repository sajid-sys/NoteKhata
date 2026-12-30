/**
 * app/api/courses/route.ts
 * REST API for Course documents in MongoDB.
 *
 * GET    /api/courses                 — list all courses (public)
 * GET    /api/courses?semesterLabel=  — list courses for a specific semester
 * POST   /api/courses                 — create a course (signed in)
 * PATCH  /api/courses                 — update a course (admin or creator)
 * DELETE /api/courses                 — delete a course (admin)
 */

import { NextRequest, NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/mongodb";
import Course from "@/lib/models/Course";
import { isMongoConnectionError } from "@/lib/localFolders";
import { deleteLocalCourse, readLocalCourses, upsertLocalCourse } from "@/lib/localCourses";
import { verifyAuth } from "@/lib/auth";
import { isAdmin } from "@/lib/authz";
import { AppError, ForbiddenError, NotFoundError } from "@/lib/errors";
import { errorResponse, fail, rateLimited } from "@/lib/api";
import { readJsonObject, requireText, validateCourseFields } from "@/lib/validation";

// ─── GET ──────────────────────────────────────────────────────────
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const semesterLabel = searchParams.get("semesterLabel");

  try {
    await connectToDatabase();

    const query = semesterLabel ? { semesterLabel } : {};
    const courses = await Course.find(query).sort({ code: 1 }).lean();

    return NextResponse.json({ success: true, data: courses });
  } catch (error: unknown) {
    if (isMongoConnectionError(error)) {
      const courses = await readLocalCourses();
      const filtered = semesterLabel
        ? courses.filter((course) => course.semesterLabel === semesterLabel)
        : courses;
      return NextResponse.json({ success: true, data: filtered });
    }

    return errorResponse("GET /api/courses", error);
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
    const fields = validateCourseFields(body);

    try {
      await connectToDatabase();

      const existing = await Course.findOne({
        code: fields.code,
        title: fields.title,
        semesterLabel: fields.semesterLabel,
      });

      if (existing) {
        const unchanged =
          existing.department === fields.department &&
          existing.creditHours === fields.creditHours &&
          (existing.instructor ?? undefined) === fields.instructor;

        // Non-admins may contribute new content, but never silently rewrite a
        // record somebody else already curated.
        if (!isAdmin(user) && !unchanged) {
          throw new ForbiddenError(
            "This course already exists. Ask an administrator to change it."
          );
        }

        existing.department = fields.department;
        existing.creditHours = fields.creditHours;
        existing.instructor = fields.instructor;
        await existing.save();

        return NextResponse.json({ success: true, data: existing });
      }

      const course = await Course.create(fields);
      return NextResponse.json({ success: true, data: course }, { status: 201 });
    } catch (error) {
      if (error instanceof AppError) return errorResponse("POST /api/courses", error);

      if (isMongoConnectionError(error)) {
        const current = await readLocalCourses();
        const existing = current.find(
          (course) =>
            course.code === fields.code &&
            course.title === fields.title &&
            course.semesterLabel === fields.semesterLabel
        );

        if (existing) {
          const unchanged =
            existing.department === fields.department &&
            existing.creditHours === fields.creditHours &&
            (existing.instructor ?? undefined) === fields.instructor;

          if (!isAdmin(user) && !unchanged) {
            throw new ForbiddenError(
              "This course already exists. Ask an administrator to change it."
            );
          }
        }

        const course = await upsertLocalCourse(fields);
        return NextResponse.json(
          { success: true, data: course },
          { status: existing ? 200 : 201 }
        );
      }

      return errorResponse("POST /api/courses", error);
    }
  } catch (error) {
    return errorResponse("POST /api/courses", error);
  }
}

// ─── PATCH ────────────────────────────────────────────────────────
export async function PATCH(request: NextRequest) {
  const user = await verifyAuth(request);
  if (!user) return fail("Unauthorized", 401);

  const limited = rateLimited(request, `catalog:write:${user.uid}`, { limit: 120 });
  if (limited) return limited;
  if (!isAdmin(user)) return fail("Only an administrator can edit courses", 403);

  try {
    const body = await readJsonObject(request);
    const id = requireText(body.id, "id", 64);

    try {
      await connectToDatabase();
      const course = await Course.findById(id);
      if (!course) throw new NotFoundError("Course not found");

      if (body.code !== undefined) course.code = requireText(body.code, "code", 40);
      if (body.title !== undefined) course.title = requireText(body.title, "title", 200);
      if (body.department !== undefined) {
        course.department = validateCourseFields({
          code: course.code,
          title: course.title,
          semesterLabel: course.semesterLabel,
          department: body.department,
        }).department;
      }
      if (body.creditHours !== undefined) {
        const parsed = validateCourseFields({
          code: course.code,
          title: course.title,
          semesterLabel: course.semesterLabel,
          department: course.department,
          creditHours: body.creditHours,
        });
        course.creditHours = parsed.creditHours;
      }
      if (body.instructor !== undefined) course.instructor = requireText(body.instructor, "instructor", 120);
      if (body.semesterLabel !== undefined) {
        course.semesterLabel = requireText(body.semesterLabel, "semesterLabel", 80);
      }

      await course.save();
      return NextResponse.json({ success: true, data: course });
    } catch (error) {
      if (error instanceof AppError) return errorResponse("PATCH /api/courses", error);
      if (isMongoConnectionError(error)) {
        // Local store has no dedicated patch path: upsert the validated record.
        const current = await readLocalCourses();
        const existing = current.find((course) => course.id === id);
        if (!existing) throw new NotFoundError("Course not found");

        const merged = {
          code: typeof body.code === "string" ? body.code : existing.code,
          title: typeof body.title === "string" ? body.title : existing.title,
          department:
            typeof body.department === "string" ? body.department : existing.department,
          creditHours:
            typeof body.creditHours === "number" ? body.creditHours : existing.creditHours,
          instructor:
            typeof body.instructor === "string" ? body.instructor : existing.instructor,
          semesterLabel:
            typeof body.semesterLabel === "string"
              ? body.semesterLabel
              : existing.semesterLabel,
        };

        const parsed = validateCourseFields(merged);
        const course = await upsertLocalCourse(parsed);
        return NextResponse.json({ success: true, data: course });
      }
      return errorResponse("PATCH /api/courses", error);
    }
  } catch (error) {
    return errorResponse("PATCH /api/courses", error);
  }
}

// ─── DELETE ───────────────────────────────────────────────────────
export async function DELETE(request: NextRequest) {
  const user = await verifyAuth(request);
  if (!user) return fail("Unauthorized", 401);

  const limited = rateLimited(request, `catalog:write:${user.uid}`, { limit: 120 });
  if (limited) return limited;
  if (!isAdmin(user)) return fail("Only an administrator can delete courses", 403);

  try {
    const body = await readJsonObject(request);
    const id = requireText(body.id, "id", 64);

    try {
      await connectToDatabase();
      const deleted = await Course.findByIdAndDelete(id);
      if (!deleted) throw new NotFoundError("Course not found");
      return NextResponse.json({ success: true });
    } catch (error) {
      if (error instanceof AppError) return errorResponse("DELETE /api/courses", error);
      if (isMongoConnectionError(error)) {
        const deleted = await deleteLocalCourse(id);
        if (!deleted) throw new NotFoundError("Course not found");
        return NextResponse.json({ success: true });
      }
      return errorResponse("DELETE /api/courses", error);
    }
  } catch (error) {
    return errorResponse("DELETE /api/courses", error);
  }
}
