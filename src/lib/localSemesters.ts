import { randomUUID } from "crypto";
import path from "path";
import { readJsonArray, updateJsonArray } from "@/lib/localData";

export type LocalSemesterRecord = {
  id: string;
  label: string;
  year: string;
  semNumber: number;
  createdAt: string;
  updatedAt: string;
};

type SemesterInput = {
  label: string;
  year: string;
  semNumber: number;
};

const FILE_PATH = path.join(process.cwd(), ".data", "semesters.json");

function normalizeSemester(value: unknown): LocalSemesterRecord | null {
  if (!value || typeof value !== "object") return null;
  const semester = value as Record<string, unknown>;
  if (typeof semester.label !== "string") return null;

  const now = new Date().toISOString();
  return {
    id: typeof semester.id === "string" ? semester.id : randomUUID(),
    label: semester.label,
    year: typeof semester.year === "string" ? semester.year : "1st Year",
    semNumber: typeof semester.semNumber === "number" ? semester.semNumber : 1,
    createdAt: typeof semester.createdAt === "string" ? semester.createdAt : now,
    updatedAt: typeof semester.updatedAt === "string" ? semester.updatedAt : now,
  };
}

function normalizeSemesters(raw: unknown[]): LocalSemesterRecord[] {
  return raw
    .map(normalizeSemester)
    .filter((semester): semester is LocalSemesterRecord => semester !== null)
    .sort((a, b) => a.semNumber - b.semNumber);
}

export async function readLocalSemesters(): Promise<LocalSemesterRecord[]> {
  return normalizeSemesters(await readJsonArray<unknown>(FILE_PATH, []));
}

/** Atomic upsert keyed by label. */
export async function upsertLocalSemester(input: SemesterInput): Promise<LocalSemesterRecord> {
  const now = new Date().toISOString();
  let result: LocalSemesterRecord | null = null;

  await updateJsonArray<unknown>(FILE_PATH, [], (raw) => {
    const semesters = normalizeSemesters(raw);
    const index = semesters.findIndex((semester) => semester.label === input.label);

    if (index >= 0) {
      const next = {
        ...semesters[index]!,
        year: input.year,
        semNumber: input.semNumber,
        updatedAt: now,
      };
      semesters[index] = next;
      result = next;
      return semesters;
    }

    const semester: LocalSemesterRecord = {
      id: randomUUID(),
      label: input.label,
      year: input.year,
      semNumber: input.semNumber,
      createdAt: now,
      updatedAt: now,
    };
    semesters.push(semester);
    semesters.sort((a, b) => a.semNumber - b.semNumber);
    result = semester;
    return semesters;
  });

  if (!result) throw new Error("Failed to save semester");
  return result;
}

export async function deleteLocalSemester(id: string): Promise<boolean> {
  let removed = false;
  await updateJsonArray<unknown>(FILE_PATH, [], (raw) => {
    const semesters = normalizeSemesters(raw);
    const next = semesters.filter((semester) => semester.id !== id);
    removed = next.length !== semesters.length;
    return next;
  });
  return removed;
}
