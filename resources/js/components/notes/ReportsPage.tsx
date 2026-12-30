import { useCallback, useEffect, useRef, useState } from "react";
import { ExternalLink, Folder, Loader2 } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { fetchWithAuth, ROLE_LABELS, sendWithAuth, type Member } from "@/lib/api";
import { semesterTitle } from "@/lib/notesRoutes";
import { REPORT_REASONS, type Report, type ReportAction, type ReportEvent } from "@/lib/reports";

const PAGE_SIZE = 20;
const TABS = { waiting: "To check", handled: "Handled", mine: "My reports" } as const;
type Tab = keyof typeof TABS;

const ACTIONS: Record<ReportAction, { label: string; title: string; hint: string }> = {
  resolve: { label: "Resolve", title: "Resolve report", hint: "Use this when the problem is fixed." },
  reject: { label: "Reject", title: "Reject report", hint: "Use this when nothing is wrong. The person who reported it sees your reason." },
  forward: { label: "Forward to admin", title: "Forward to admin", hint: "Use this when the problem is real and an admin has to act." },
};

const when = (value: string) => new Date(value).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });

function statusOf(report: Report): string {
  if (report.status === "resolved") return "Resolved";
  if (report.status === "rejected") return "Rejected";
  if (report.status === "open") return "Waiting for CR";
  return report.forwardedAs === "forwarded" ? "With the admins" : "With the top admin";
}

function describe(event: ReportEvent): string {
  const who = event.actorName ? `${event.actorName}${event.actorRole ? ` (${ROLE_LABELS[event.actorRole]})` : ""}` : "Someone";
  switch (event.action) {
    case "sent": return `Reported by ${who}`;
    case "forwarded": return `Forwarded to the admins by ${who}`;
    case "unanswered": return "Not answered by CR, sent to the top admin";
    case "no-cr": return "No CR for this note, sent to the top admin";
    case "resolved": return `Resolved by ${who}`;
    case "rejected": return `Rejected by ${who}`;
  }
}

interface Props {
  me: Member;
  /** Start on the reports this person sent, as links from their notifications do. */
  showMine: boolean;
  onOpenFolder: (id: string) => void;
  /** Something was handled, so the number in the menu may be out of date. */
  onChanged: () => void;
}

/** Reports to check, for CRs, teachers and admins, and the ones someone sent. */
export function ReportsPage({ me, showMine, onOpenFolder, onChanged }: Props) {
  const tabs: Tab[] = me.role === "student" ? ["mine"] : me.role === "admin" ? ["waiting", "handled"] : ["waiting", "handled", "mine"];
  const [tab, setTab] = useState<Tab>(showMine && tabs.includes("mine") ? "mine" : tabs[0]);
  const [reports, setReports] = useState<Report[]>([]);
  const [total, setTotal] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const latestLoad = useRef(0);

  const [acting, setActing] = useState<{ report: Report; action: ReportAction } | null>(null);
  const [message, setMessage] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const load = useCallback(async (page: number) => {
    const load = ++latestLoad.current;
    setIsLoading(true);
    try {
      const query = new URLSearchParams({ ...(tab === "mine" ? { box: "mine" } : { box: "inbox", state: tab }), page: String(page), limit: String(PAGE_SIZE) });
      const res = await fetchWithAuth(`/api/reports?${query}`);
      if (load !== latestLoad.current) return;
      if (!res.success) throw new Error(res.error);
      setReports((prev) => (page === 1 ? res.data : [...prev, ...res.data.filter((report: Report) => !prev.some((p) => p.id === report.id))]));
      setTotal(res.pagination.total);
      setError(null);
    } catch (err) {
      if (load === latestLoad.current) setError(err instanceof Error ? err.message : "The reports could not be loaded");
    } finally {
      if (load === latestLoad.current) setIsLoading(false);
    }
  }, [tab]);

  useEffect(() => {
    setReports([]);
    void load(1);
    return () => {
      latestLoad.current++;
    };
  }, [load]);

  const begin = (report: Report, action: ReportAction) => {
    setActing({ report, action });
    setMessage("");
    setSaveError(null);
  };

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!acting) return;
    setIsSaving(true);
    setSaveError(null);
    try {
      await sendWithAuth<Report>("PATCH", "/api/reports", { id: acting.report.id, action: acting.action, message });
      setActing(null);
      onChanged();
      await load(1);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "The report could not be saved");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <h1 className="font-serif text-2xl md:text-3xl">{tabs.length === 1 ? TABS[tabs[0]] : "Reports"}</h1>

      {tabs.length > 1 && (
        <div role="group" aria-label="Show" className="flex flex-wrap gap-2">
          {tabs.map((id) => (
            <button
              key={id}
              type="button"
              aria-pressed={tab === id}
              onClick={() => setTab(id)}
              className={`h-11 cursor-pointer rounded-lg border px-4 text-sm font-medium outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 ${
                tab === id ? "border-accent bg-accent text-accent-foreground" : "border-input bg-card hover:bg-muted"
              }`}
            >
              {TABS[id]}
            </button>
          ))}
        </div>
      )}

      {error ? (
        <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{error}</p>
      ) : reports.length === 0 ? (
        <p className="rounded-xl border border-dashed border-input px-4 py-12 text-center text-muted-foreground">
          {isLoading
            ? "Loading…"
            : tab === "waiting"
            ? "Nothing to check."
            : tab === "handled"
            ? "No handled reports yet."
            : "You have not reported anything. To report a note, open it and choose Report a problem."}
        </p>
      ) : (
        <ul className="flex flex-col gap-4">
          {reports.map((report) => (
            <li key={report.id} className="flex flex-col gap-4 rounded-xl border bg-card p-4 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                <div className="min-w-0">
                  <h2 className="font-medium break-words">{report.noteTitle}</h2>
                  <p className="text-sm text-muted-foreground">
                    {[REPORT_REASONS[report.reason], semesterTitle(report.semester)].filter(Boolean).join(", ")}
                  </p>
                </div>
                <span className="rounded-full bg-secondary px-2.5 py-0.5 text-xs font-medium text-secondary-foreground">{statusOf(report)}</span>
              </div>

              {report.message && <p className="break-words whitespace-pre-line">{report.message}</p>}

              {report.actions.length > 0 && report.answerBy && (
                <p className={`rounded-lg p-3 text-sm ${report.isLate ? "bg-accent/15" : "bg-muted"}`}>
                  {report.isLate && <strong className="font-medium">Reminder: </strong>}
                  Answer by {when(report.answerBy)}, or it goes to the top admin.
                </p>
              )}

              <ol className="flex flex-col gap-2 border-l-2 pl-3 text-sm">
                {report.events.map((event) => (
                  <li key={event.id}>
                    <p>{describe(event)}</p>
                    <p className="text-muted-foreground">{when(event.at)}</p>
                    {event.message && <p className="mt-1 break-words whitespace-pre-line">“{event.message}”</p>}
                  </li>
                ))}
              </ol>

              {report.isAboutMe && report.actions.length > 0 && (
                <p className="text-sm text-muted-foreground">You uploaded this note, so you can fix it but not close the report yourself.</p>
              )}

              <div className="flex flex-wrap gap-2">
                {report.actions.map((action) => (
                  <Button key={action} variant={action === "resolve" ? "accent" : "outline"} onClick={() => begin(report, action)}>
                    {ACTIONS[action].label}
                  </Button>
                ))}
                {report.note ? (
                  <>
                    {report.note.folderId && (
                      <Button variant="ghost" onClick={() => onOpenFolder(report.note!.folderId!)}>
                        <Folder /> Open folder
                      </Button>
                    )}
                    <a
                      href={`https://drive.google.com/file/d/${encodeURIComponent(report.note.driveId)}/view`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={buttonVariants({ variant: "ghost" })}
                    >
                      <ExternalLink /> Open file
                    </a>
                  </>
                ) : (
                  <p className="self-center text-sm text-muted-foreground">This note is no longer available to you.</p>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {!error && reports.length > 0 && reports.length < total && (
        <Button variant="outline" className="self-center" disabled={isLoading} onClick={() => void load(Math.floor(reports.length / PAGE_SIZE) + 1)}>
          Show more
        </Button>
      )}

      <Dialog open={!!acting} onOpenChange={(open) => !open && setActing(null)}>
        {acting && (
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{ACTIONS[acting.action].title}</DialogTitle>
              <DialogDescription>{ACTIONS[acting.action].hint}</DialogDescription>
            </DialogHeader>
            <form onSubmit={save} className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="report-answer" className="field-label">{acting.action === "reject" ? "Reason" : "Message (optional)"}</label>
                <Textarea id="report-answer" required={acting.action === "reject"} maxLength={1000} value={message} onChange={(e) => setMessage(e.target.value)} />
              </div>
              {saveError && <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{saveError}</p>}
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setActing(null)}>Cancel</Button>
                <Button type="submit" variant="accent" disabled={isSaving}>
                  {isSaving && <Loader2 className="animate-spin" />} {ACTIONS[acting.action].label}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}
