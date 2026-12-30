/**
 * Input validation shared by the API routes.
 *
 * Everything that ends up in MongoDB or in the local JSON store goes through
 * here: fixed enums for the fields the UI switches on, hard length caps, and
 * strict id parsing so `folderId`/`parentId` can never smuggle arbitrary
 * strings (e.g. "../../etc/passwd") into the data store.
 */
import { ValidationError } from "@/lib/errors";

export const DEPARTMENTS = ["CSE", "EEE", "Civil", "Mechanical"] as const;
export const YEARS = ["1st Year", "2nd Year", "3rd Year", "4th Year"] as const;
export const COLORS = ["blue", "yellow", "grey", "red", "green"] as const;
export const FILE_TYPES = ["Notes", "Questions", "Hand Note", "Others Campus Note"] as const;

export type Department = (typeof DEPARTMENTS)[number];
export type Year = (typeof YEARS)[number];
export type Color = (typeof COLORS)[number];
export type FileType = (typeof FILE_TYPES)[number];

export const LIMITS = {
  folderName: 120,
  fileName: 300,
  subject: 120,
  driveId: 500,
  size: 30,
  courseCode: 40,
  courseTitle: 200,
  instructor: 120,
  semesterLabel: 80,
  search: 100,
} as const;

/** Mongo ObjectIds are 24 hex chars; local ids are UUIDs. */
const RESOURCE_ID = /^[A-Za-z0-9_-]{1,64}$/;
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

export function isValidResourceId(value: unknown): value is string {
  return typeof value === "string" && RESOURCE_ID.test(value);
}

export function requireText(value: unknown, field: string, maxLength: number): string {
  if (typeof value !== "string") throw new ValidationError(`${field} is required`);
  const trimmed = value.trim();
  if (!trimmed) throw new ValidationError(`${field} is required`);
  if (trimmed.length > maxLength) {
    throw new ValidationError(`${field} must be at most ${maxLength} characters`);
  }
  if (CONTROL_CHARS.test(trimmed)) throw new ValidationError(`${field} contains invalid characters`);
  return trimmed;
}

export function optionalText(
  value: unknown,
  field: string,
  maxLength: number
): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  return requireText(value, field, maxLength);
}

export function requireOneOf<T extends string>(
  value: unknown,
  allowed: readonly T[],
  field: string
): T {
  if (typeof value !== "string" || !allowed.includes(value as T)) {
    throw new ValidationError(`${field} must be one of: ${allowed.join(", ")}`);
  }
  return value as T;
}

export function optionalOneOf<T extends string>(
  value: unknown,
  allowed: readonly T[],
  field: string
): T | undefined {
  if (value === undefined) return undefined;
  return requireOneOf(value, allowed, field);
}

/**
 * `undefined` means "field not supplied" (leave unchanged), `null` means
 * "root / no parent", a string must look like a local or Mongo id.
 */
export function optionalResourceId(
  value: unknown,
  field: string
): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  if (!isValidResourceId(value)) throw new ValidationError(`${field} is invalid`);
  return value;
}

export function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function cleanSearch(value: string | null): string {
  if (!value) return "";
  return value.trim().slice(0, LIMITS.search);
}

export interface Pagination {
  page: number;
  limit: number;
}

export function parsePagination(searchParams: URLSearchParams): Pagination {
  const rawPage = Number(searchParams.get("page") ?? "1");
  const rawLimit = Number(searchParams.get("limit") ?? "100");
  const page = Number.isFinite(rawPage) ? Math.max(1, Math.floor(rawPage)) : 1;
  const limit = Number.isFinite(rawLimit)
    ? Math.min(200, Math.max(1, Math.floor(rawLimit)))
    : 100;
  return { page, limit };
}

// ─── Folders ──────────────────────────────────────────────────────
export interface FolderFields {
  name?: string;
  department?: Department;
  year?: Year;
  color?: Color;
  parentId?: string | null;
}

export function validateFolderFields(
  input: Record<string, unknown>,
  { partial = false }: { partial?: boolean } = {}
): FolderFields {
  const fields: FolderFields = {};

  if (!partial || input.name !== undefined) {
    fields.name = requireText(input.name, "name", LIMITS.folderName);
  }
  if (!partial || input.department !== undefined) {
    fields.department = requireOneOf(input.department, DEPARTMENTS, "department");
  }
  if (!partial || input.year !== undefined) {
    fields.year = requireOneOf(input.year, YEARS, "year");
  }
  if (!partial || input.color !== undefined) {
    fields.color = requireOneOf(input.color, COLORS, "color");
  }
  if ("parentId" in input) {
    fields.parentId = optionalResourceId(input.parentId, "parentId") ?? null;
  }

  return fields;
}

// ─── Files ────────────────────────────────────────────────────────
export interface FileFields {
  title?: string;
  subject?: string;
  department?: Department;
  year?: Year;
  type?: FileType;
  driveId?: string;
  color?: Color;
  size?: string;
  folderId?: string | null;
}

export function validateFileFields(
  input: Record<string, unknown>,
  { partial = false }: { partial?: boolean } = {}
): FileFields {
  const fields: FileFields = {};

  if (!partial || input.title !== undefined) {
    fields.title = requireText(input.title, "title", LIMITS.fileName);
  }
  if (!partial || input.subject !== undefined) {
    fields.subject = requireText(input.subject, "subject", LIMITS.subject);
  }
  if (!partial || input.department !== undefined) {
    fields.department = requireOneOf(input.department, DEPARTMENTS, "department");
  }
  if (!partial || input.year !== undefined) {
    fields.year = requireOneOf(input.year, YEARS, "year");
  }
  if (!partial || input.type !== undefined) {
    fields.type = requireOneOf(input.type, FILE_TYPES, "type");
  }
  if (!partial || input.driveId !== undefined) {
    fields.driveId = requireText(input.driveId, "driveId", LIMITS.driveId);
  }
  if (!partial || input.color !== undefined) {
    fields.color = requireOneOf(input.color, COLORS, "color");
  }
  if (input.size !== undefined) {
    fields.size = optionalText(input.size, "size", LIMITS.size);
  }
  if ("folderId" in input) {
    fields.folderId = optionalResourceId(input.folderId, "folderId") ?? null;
  }

  return fields;
}

// ─── Courses / semesters ──────────────────────────────────────────
export interface CourseFields {
  code: string;
  title: string;
  department: string;
  creditHours: number;
  instructor?: string;
  semesterLabel: string;
}

export function validateCourseFields(input: Record<string, unknown>): CourseFields {
  const code = requireText(input.code, "code", LIMITS.courseCode);
  const title = requireText(input.title, "title", LIMITS.courseTitle);
  const department = requireOneOf(input.department, DEPARTMENTS, "department");
  const semesterLabel = requireText(input.semesterLabel, "semesterLabel", LIMITS.semesterLabel);
  const instructor = optionalText(input.instructor, "instructor", LIMITS.instructor);

  let creditHours = 3;
  if (input.creditHours !== undefined) {
    if (typeof input.creditHours !== "number" || !Number.isFinite(input.creditHours)) {
      throw new ValidationError("creditHours must be a number");
    }
    if (input.creditHours < 0 || input.creditHours > 20) {
      throw new ValidationError("creditHours must be between 0 and 20");
    }
    creditHours = input.creditHours;
  }

  return { code, title, department, creditHours, instructor, semesterLabel };
}

export interface SemesterFields {
  label: string;
  year: Year;
  semNumber: number;
}

export function validateSemesterFields(input: Record<string, unknown>): SemesterFields {
  const label = requireText(input.label, "label", LIMITS.semesterLabel);
  const year = requireOneOf(input.year, YEARS, "year");
  const raw = input.semNumber;
  if (typeof raw !== "number" || !Number.isInteger(raw) || raw < 1 || raw > 8) {
    throw new ValidationError("semNumber must be an integer between 1 and 8");
  }
  return { label, year, semNumber: raw };
}

/** Reads and parses a JSON object body, rejecting wrong content types. */
export async function readJsonObject(request: Request): Promise<Record<string, unknown>> {
  const contentType = (request.headers.get("content-type") ?? "").toLowerCase();
  if (!contentType.includes("application/json")) {
    throw new ValidationError("Content-Type must be application/json");
  }
  let parsed: unknown;
  try {
    parsed = await request.json();
  } catch {
    throw new ValidationError("Invalid JSON body");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new ValidationError("Invalid JSON body");
  }
  return parsed as Record<string, unknown>;
}
