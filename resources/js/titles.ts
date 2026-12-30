import { parseNotesPath } from "@/lib/notesRoutes";

/** Page titles for in-app navigation; PageController sets the same ones on load. */
export function titleFor(pathname: string): string {
  if (!/^\/notes(\/|$)/.test(pathname)) return "Faridpur Engineering College";

  const { view, folderId, courseCode } = parseNotesPath(pathname);
  const name = courseCode
    ? `${courseCode} Files`
    : folderId
      ? "Folder"
      : { dashboard: "Dashboard", calendar: "Calendar", courses: "My Courses", files: "Files", settings: "Settings", profile: "Profile", reports: "Reports", users: "Users" }[view];
  return `${name} · NoteKhata`;
}
