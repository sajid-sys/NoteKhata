import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { sendWithAuth } from "@/lib/api";
import { needsMessage, REPORT_REASONS, type Report } from "@/lib/reports";

interface Props {
  note: { id: string; title: string };
  onClose: () => void;
  onSent: () => void;
  onShowReports: () => void;
}

/** Tells the CR of the semester that something is wrong with a note. */
export function ReportDialog({ note, onClose, onSent, onShowReports }: Props) {
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState("");
  const [sent, setSent] = useState<Report | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const send = async (event: React.FormEvent) => {
    event.preventDefault();
    setIsSending(true);
    setError(null);
    try {
      setSent(await sendWithAuth<Report>("POST", "/api/reports", { fileId: note.id, reason, message }));
      onSent();
    } catch (err) {
      setError(err instanceof Error ? err.message : "The report could not be sent");
    } finally {
      setIsSending(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{sent ? "Report sent" : "Report a problem"}</DialogTitle>
          <DialogDescription>
            {!sent
              ? note.title
              : sent.forwardedAs
              ? "There is no CR for this note, so it went to the top admin."
              : "The CR will check it. Without an answer in 3 days it goes to the top admin."}
          </DialogDescription>
        </DialogHeader>
        {sent ? (
          <DialogFooter>
            <Button variant="outline" onClick={onShowReports}>See my reports</Button>
            <Button variant="accent" onClick={onClose}>Done</Button>
          </DialogFooter>
        ) : (
          <form onSubmit={send} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="report-reason" className="field-label">What is wrong?</label>
              <select id="report-reason" className="field-select" required value={reason} onChange={(e) => setReason(e.target.value)}>
                <option value="">Select a reason</option>
                {Object.entries(REPORT_REASONS).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="report-message" className="field-label">Message{!needsMessage(reason) && " (optional)"}</label>
              <Textarea id="report-message" required={needsMessage(reason)} maxLength={1000} value={message} onChange={(e) => setMessage(e.target.value)} />
              <p className="text-sm text-muted-foreground">The people who check it see your name, except the uploader.</p>
            </div>
            {error && <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
              <Button type="submit" variant="accent" disabled={isSending}>
                {isSending && <Loader2 className="animate-spin" />} Send report
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
