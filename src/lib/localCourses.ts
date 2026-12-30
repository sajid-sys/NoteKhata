import { randomUUID } from "crypto";
import path from "path";
import { readJsonArray, updateJsonArray } from "@/lib/localData";

export type LocalCourseRecord = {
  id: string;
  code: string;
  title: string;
  department: string;
  creditHours: number;
  instructor?: string;
  semesterLabel: string;
  createdAt: string;
  updatedAt: string;
};

type CourseInput = {
  code: string;
  title: string;
  department: string;
  creditHours?: number;
  instructor?: string;
  semesterLabel: string;
};

const FILE_PATH = path.join(process.cwd(), ".data", "courses.json");

function normalizeCourse(value: unknown): LocalCourseRecord | null {
  if (!value || typeof value !== "object") return null;
  const course = value as Record<string, unknown>;
  if (typeof course.code !== "string" || typeof course.title !== "string") return null;

  const now = new Date().toISOString();
  return {
    id: typeof course.id === "string" ? course.id : randomUUID(),
    code: course.code,
    title: course.title,
    department: typeof course.department === "string" ? course.department : "CSE",
    creditHours: typeof course.creditHours === "number" ? course.creditHours : 3,
    instructor: typeof course.instructor === "string" ? course.instructor : undefined,
    semesterLabel: typeof course.semesterLabel === "string" ? course.semesterLabel : "",
    createdAt: typeof course.createdAt === "string" ? course.createdAt : now,
    updatedAt: typeof course.updatedAt === "string" ? course.updatedAt : now,
  };
}

function normalizeCourses(raw: unknown[]): LocalCourseRecord[] {
  return raw
    .map(normalizeCourse)
    .filter((course): course is LocalCourseRecord => course !== null)
    .sort((a, b) => a.code.localeCompare(b.code));
}

export async function readLocalCourses(): Promise<LocalCourseRecord[]> {
  return normalizeCourses(await readJsonArray<unknown>(FILE_PATH, []));
}

/**
 * Atomic upsert. The identity includes the semester so an elective code used in
 * several semesters (e.g. CSE-4XXX) is not overwritten across semesters.
 */
export async function upsertLocalCourse(input: CourseInput): Promise<LocalCourseRecord> {
  const now = new Date().toISOString();
  let result: LocalCourseRecord | null = null;

  await updateJsonArray<unknown>(FILE_PATH, [], (raw) => {
    const courses = normalizeCourses(raw);
    const index = courses.findIndex(
      (course) =>
        course.code === input.code &&
        course.title === input.title &&
        course.semesterLabel === input.semesterLabel
    );

    if (index >= 0) {
      const next = {
        ...courses[index]!,
        department: input.department,
        creditHours: input.creditHours ?? 3,
        instructor: input.instructor,
        updatedAt: now,
      };
      courses[index] = next;
      result = next;
      return courses;
    }

    const course: LocalCourseRecord = {
      id: randomUUID(),
      code: input.code,
      title: input.title,
      department: input.department,
      creditHours: input.creditHours ?? 3,
      instructor: input.instructor,
      semesterLabel: input.semesterLabel,
      createdAt: now,
      updatedAt: now,
    };
    courses.push(course);
    courses.sort((a, b) => a.code.localeCompare(b.code));
    result = course;
    return courses;
  });

  if (!result) throw new Error("Failed to save course");
  return result;
}

export async function deleteLocalCourse(id: string): Promise<boolean> {
  let removed = false;
  await updateJsonArray<unknown>(FILE_PATH, [], (raw) => {
    const courses = normalizeCourses(raw);
    const next = courses.filter((course) => course.id !== id);
    removed = next.length !== courses.length;
    return next;
  });
  return removed;
}

/** Replaces the course collection verbatim; used by the one-time migration. */
export async function writeLocalCourses(courses: LocalCourseRecord[]): Promise<void> {
  await updateJsonArray<unknown>(FILE_PATH, [], () => courses);
}
