import { useEffect, useState, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { driveIdFrom, fetchWithAuth, sendWithAuth } from "@/lib/api";

const TYPES = { Notes: "Lecture notes", Questions: "Question paper", "Hand Note": "Hand notes", "Others Campus Note": "Other campus notes" };

interface Note {
  id: string;
  title: string;
  type: string;
  driveId: string;
  folderId?: string | null;
}

interface Folder {
  id: string;
  name: string;
  department: string;
  year: string;
  canContribute?: boolean;
}

const driveLink = (id: string) => `https://drive.google.com/file/d/${encodeURIComponent(id)}/view`;

interface EditProps<F extends Folder> {
  note: Note;
  /** Every folder, and the course each one belongs to (null when it has none). */
  folders: F[];
  courseOf: (folder: F) => string | null;
  onClose: () => void;
  onSaved: () => void;
}

/** Changes a note's title, type, link or folder. */
export function EditNoteDialog<F extends Folder>({ note, folders, courseOf, onClose, onSaved }: EditProps<F>) {
  const [title, setTitle] = useState(note.title);
  const [type, setType] = useState(note.type);
  const [link, setLink] = useState(driveLink(note.driveId));
  const [folderId, setFolderId] = useState(note.folderId ?? "");
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Notes belong in a course; the current folder stays selectable either way.
  const choices = folders.filter((f) => f.id === note.folderId || (f.canContribute && courseOf(f)));

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setIsSaving(true);
    setError(null);
    const folder = folderId !== (note.folderId ?? "") ? folders.find((f) => f.id === folderId) : undefined;
    try {
      await sendWithAuth("PATCH", "/api/files", {
        id: note.id,
        title,
        type,
        driveId: driveIdFrom(link),
        // In a new folder the note takes that folder's subject and year.
        ...(folder && { folderId: folder.id, subject: folder.name, department: folder.department, year: folder.year }),
      });
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "The note could not be saved");
      setIsSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit note</DialogTitle>
          <DialogDescription>The old details are kept in the note's history.</DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="edit-title" className="field-label">Title</label>
            <Input id="edit-title" required value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="edit-type" className="field-label">Type</label>
            <select id="edit-type" className="field-select" value={type} onChange={(e) => setType(e.target.value)}>
              {Object.entries(TYPES).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="edit-folder" className="field-label">Folder</label>
            <select id="edit-folder" className="field-select" required={!!note.folderId} value={folderId} onChange={(e) => setFolderId(e.target.value)}>
              {!choices.some((f) => f.id === note.folderId) && <option value={note.folderId ?? ""}>Current place</option>}
              {choices.map((f) => (
                <option key={f.id} value={f.id}>{[f.name, courseOf(f)].filter(Boolean).join(", ")}</option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="edit-link" className="field-label">Google Drive link or file ID</label>
            <Input id="edit-link" required value={link} onChange={(e) => setLink(e.target.value)} />
          </div>
          {error && <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" variant="accent" disabled={isSaving}>
              {isSaving && <Loader2 className="animate-spin" />} Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

interface Edit {
  id: string;
  editorName: string;
  editedAt: string;
  changes: Record<string, { from: string | null; to: string | null }>;
}

const FIELDS: Record<string, string> = {
  title: "Title", type: "Type", driveId: "Link", folderId: "Folder", subject: "Subject", department: "Department", year: "Year",
};

/** Who changed a note, what it said before, and a way to put an old link back. */
export function NoteHistoryDialog({ note, onClose, onSaved }: { note: Note; onClose: () => void; onSaved: () => void }) {
  const [edits, setEdits] = useState<Edit[] | null>(null);
  const [folders, setFolders] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [isRestoring, setIsRestoring] = useState(false);

  useEffect(() => {
    let isStale = false;
    fetchWithAuth(`/api/files/history?fileId=${encodeURIComponent(note.id)}`)
      .then((res) => {
        if (isStale) return;
        if (!res.success) throw new Error(res.error);
        setEdits(res.data);
        setFolders(res.folders);
      })
      .catch((err) => !isStale && setError(err instanceof Error ? err.message : "The history could not be loaded"));
    return () => {
      isStale = true;
    };
  }, [note.id]);

  const restore = async (driveId: string) => {
    setIsRestoring(true);
    try {
      await sendWithAuth("PATCH", "/api/files", { id: note.id, driveId });
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "The link could not be restored");
      setIsRestoring(false);
    }
  };

  const show = (field: string, value: string | null): ReactNode => {
    if (!value) return "none";
    if (field === "folderId") return folders[value] ?? "a deleted folder";
    if (field === "type") return TYPES[value as keyof typeof TYPES] ?? value;
    if (field !== "driveId") return value;
    return (
      <a className="break-all underline underline-offset-4" href={driveLink(value)} target="_blank" rel="noopener noreferrer">{value}</a>
    );
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>History</DialogTitle>
          <DialogDescription>{note.title}</DialogDescription>
        </DialogHeader>
        {error && <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
        {!edits && !error && <p className="text-sm text-muted-foreground">Loading…</p>}
        {edits?.length === 0 && <p className="text-sm text-muted-foreground">This note has not been changed.</p>}
        {!!edits?.length && (
          <ol className="flex max-h-96 flex-col divide-y overflow-y-auto">
            {edits.map((edit) => (
              <li key={edit.id} className="py-3 text-sm first:pt-0">
                <p className="font-medium">{edit.editorName}</p>
                <p className="text-muted-foreground">
                  {new Date(edit.editedAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}
                </p>
                <dl className="mt-2 flex flex-col gap-1.5">
                  {Object.entries(edit.changes).filter(([field]) => FIELDS[field]).map(([field, { from, to }]) => (
                    <div key={field}>
                      <dt className="text-muted-foreground">{FIELDS[field]}</dt>
                      <dd className="break-words">{show(field, from)} → {show(field, to)}</dd>
                    </div>
                  ))}
                </dl>
                {edit.changes.driveId?.from && edit.changes.driveId.from !== note.driveId && (
                  <Button variant="outline" size="sm" className="mt-2" disabled={isRestoring} onClick={() => void restore(edit.changes.driveId.from!)}>
                    Restore old link
                  </Button>
                )}
              </li>
            ))}
          </ol>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
