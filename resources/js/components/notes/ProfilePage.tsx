import { useState, type ReactNode } from "react";
import { Flag, Loader2, LogOut, Pencil, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DEPARTMENTS, ROLE_LABELS, type Member, type ProfileChanges } from "@/lib/api";
import { semesterTitle } from "@/lib/notesRoutes";

/** Sessions to choose from, newest first: 2026-27, 2025-26 and so on. */
function recentSessions(): string[] {
  const year = new Date().getFullYear();
  return Array.from({ length: 10 }, (_, i) => `${year - i}-${String((year - i + 1) % 100).padStart(2, "0")}`);
}

interface Props {
  me: Member;
  onSave: (changes: ProfileChanges) => Promise<unknown>;
  onChooseSemester: () => void;
  onManageUsers: () => void;
  /** Reports this person still has to check. */
  waitingReports: number;
  onShowReports: () => void;
  onSignOut: () => void;
}

/** The signed-in person's own details. */
export function ProfilePage({ me, onSave, onChooseSemester, onManageUsers, waitingReports, onShowReports, onSignOut }: Props) {
  const [isEditing, setIsEditing] = useState(false);
  const [name, setName] = useState("");
  const [department, setDepartment] = useState("");
  const [session, setSession] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isTeacher = me.role === "teacher";
  const readsAll = isTeacher || me.role === "admin";
  const sessions = recentSessions();
  if (me.session && !sessions.includes(me.session)) sessions.push(me.session);

  const beginEdit = () => {
    setName(me.name ?? "");
    setDepartment(me.department ?? "");
    setSession(me.session ?? "");
    setError(null);
    setIsEditing(true);
  };

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setIsSaving(true);
    setError(null);
    try {
      await onSave({ name, department: department || null, ...(!isTeacher && { session: session || null }) });
      setIsEditing(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Your profile could not be saved");
    } finally {
      setIsSaving(false);
    }
  };

  const row = (label: string, value: ReactNode, note?: string, htmlFor?: string) => (
    <div className="grid gap-1 px-4 py-3 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-4">
      <dt className="text-sm text-muted-foreground sm:pt-0.5">{htmlFor ? <label htmlFor={htmlFor}>{label}</label> : label}</dt>
      <dd className="min-w-0 break-words">
        {value}
        {note && <p className="text-sm text-muted-foreground">{note}</p>}
      </dd>
    </div>
  );
  const notSet = <span className="text-muted-foreground">Not set</span>;

  return (
    <form onSubmit={save} className="mx-auto flex max-w-2xl flex-col gap-6">
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-serif text-2xl md:text-3xl">Profile</h1>
        {!isEditing && (
          <Button type="button" variant="outline" onClick={beginEdit}>
            <Pencil /> Edit
          </Button>
        )}
      </div>

      <dl className="divide-y rounded-xl border bg-card">
        {row(
          "Name",
          isEditing ? (
            <Input id="profile-name" required maxLength={120} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
          ) : me.name || notSet,
          undefined,
          isEditing ? "profile-name" : undefined,
        )}
        {row("Email", me.email || notSet)}
        {row("Role", me.isTopAdmin ? "Top admin" : ROLE_LABELS[me.role], [me.fullAccess && "Full access to your semester.", me.managesStudents && "Can change student semesters."].filter(Boolean).join(" "))}
        {row(
          "Department",
          isEditing ? (
            <select id="profile-department" className="field-select" value={department} onChange={(e) => setDepartment(e.target.value)}>
              <option value="">Not set</option>
              {DEPARTMENTS.map((name) => <option key={name} value={name}>{name}</option>)}
            </select>
          ) : me.department || notSet,
          undefined,
          isEditing ? "profile-department" : undefined,
        )}
        {!isTeacher && row(
          "Session",
          isEditing ? (
            <select id="profile-session" className="field-select" value={session} onChange={(e) => setSession(e.target.value)}>
              <option value="">Not set</option>
              {sessions.map((name) => <option key={name} value={name}>{name}</option>)}
            </select>
          ) : me.session || notSet,
          undefined,
          isEditing ? "profile-session" : undefined,
        )}
        {row(
          "Semester",
          semesterTitle(me.semester) ?? (readsAll ? "All semesters" : (
            <Button type="button" variant="outline" size="sm" onClick={onChooseSemester}>Choose your semester</Button>
          )),
          !readsAll && me.semester ? "You can open notes for this semester and earlier. If it is wrong, ask an admin." : undefined,
        )}
      </dl>

      {error && <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
      {isEditing ? (
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={() => setIsEditing(false)}>Cancel</Button>
          <Button type="submit" variant="accent" disabled={isSaving}>
            {isSaving && <Loader2 className="animate-spin" />} Save
          </Button>
        </div>
      ) : (
        // Phones have no room for these in the menus.
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" onClick={onShowReports}>
            <Flag /> {me.role === "student" ? "My reports" : waitingReports ? `Reports (${waitingReports} to check)` : "Reports"}
          </Button>
          {(me.role === "admin" || me.managesStudents) && (
            <Button type="button" variant="outline" onClick={onManageUsers}>
              <Users /> {me.role === "admin" ? "Manage users" : "Student semesters"}
            </Button>
          )}
          <Button type="button" variant="outline" className="sm:hidden" onClick={onSignOut}>
            <LogOut /> Sign out
          </Button>
        </div>
      )}
    </form>
  );
}
