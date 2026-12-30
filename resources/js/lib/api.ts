import { getAccessToken } from "@/lib/auth";

export const getAuthHeaders = async (): Promise<Record<string, string>> => {
  const token = await getAccessToken();
  return token ? { "Authorization": `Bearer ${token}` } : {};
};

// Folders and files say whether the viewer may manage them, so these reads
// must carry the sign-in token too.
export const fetchWithAuth = async (url: string) =>
  fetch(url, { headers: await getAuthHeaders() }).then((r) => r.json());

/** Sends a change and returns the saved record; throws the server's message if refused. */
export async function sendWithAuth<T>(method: "POST" | "PATCH" | "DELETE", url: string, body: object): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json", ...(await getAuthHeaders()) },
    body: JSON.stringify(body),
  });
  const json = await res.json();
  if (!json.success) throw new Error(json.error);
  return json.data as T;
}

export type Role = "student" | "cr" | "teacher" | "admin";

/** Someone who has signed in, as /api/me and /api/users return them. */
export interface Member {
  id: string;
  name: string | null;
  email: string | null;
  emailVerified: boolean;
  role: Role;
  semester: number | null;
  department: string | null;
  /** Such as 2021-22. */
  session: string | null;
  /** A CR who may also manage every folder and note of their semester. */
  fullAccess: boolean;
  /** A CR who may also change the semester of students. */
  managesStudents: boolean;
  isTopAdmin: boolean;
}

export const DEPARTMENTS = ["CSE", "EEE", "Civil", "Mechanical"] as const;

/** What people may change about themselves. */
export type ProfileChanges = Partial<Pick<Member, "name" | "semester" | "department" | "session">>;

export const ROLE_LABELS: Record<Role, string> = { student: "Student", cr: "CR", teacher: "Teacher", admin: "Admin" };

/** The file id from a Google Drive link, or the text itself when it is already an id. */
export function driveIdFrom(value: string): string {
  const text = value.trim();
  if (!text.includes("drive.google.com")) return text;
  return (text.match(/\/d\/([a-zA-Z0-9_-]+)/) ?? text.match(/id=([a-zA-Z0-9_-]+)/))?.[1] ?? text;
}
