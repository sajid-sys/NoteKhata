import type { Role } from "@/lib/api";

export const REPORT_REASONS = {
  "wrong-file": "Wrong file",
  "broken-link": "Link does not open",
  "wrong-place": "Wrong course or folder",
  unreadable: "Cannot be read",
  uploader: "Problem with the uploader",
  other: "Something else",
} as const;
export type ReportReason = keyof typeof REPORT_REASONS;

/** These say too little without a message. */
export const needsMessage = (reason: string) => reason === "uploader" || reason === "other";

export type ReportAction = "resolve" | "reject" | "forward";

export interface ReportEvent {
  id: string;
  action: "sent" | "forwarded" | "unanswered" | "no-cr" | "resolved" | "rejected";
  actorName: string | null;
  actorRole: Role | null;
  message: string | null;
  at: string;
}

/** A report as /api/reports returns it. */
export interface Report {
  id: string;
  noteTitle: string;
  note: { folderId: string | null; driveId: string } | null;
  semester: number | null;
  reason: ReportReason;
  message: string | null;
  status: "open" | "forwarded" | "resolved" | "rejected";
  forwardedAs: "forwarded" | "unanswered" | "no-cr" | null;
  /** Null when the viewer uploaded the note, so they are not told who sent it. */
  reporterName: string | null;
  isAboutMe: boolean;
  answerBy: string | null;
  /** The CR has been silent long enough for a reminder. */
  isLate: boolean;
  actions: ReportAction[];
  events: ReportEvent[];
  createdAt: string;
}
