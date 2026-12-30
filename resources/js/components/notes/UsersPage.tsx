import { useEffect, useState } from "react";
import { Loader2, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { fetchWithAuth, ROLE_LABELS, sendWithAuth, type Member, type Role } from "@/lib/api";
import { SEMESTERS } from "@/lib/notesRoutes";

const nameOf = (member: Member) => member.name || member.email || "No name";
const PAGE_SIZE = 50;

/**
 * Where administrators decide who is a CR, a teacher or an admin. An allowed
 * CR gets only the students, and can change only their semester.
 */
export function UsersPage({ me }: { me: Member }) {
  const isAdmin = me.role === "admin";
  const [members, setMembers] = useState<Member[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [role, setRole] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [editing, setEditing] = useState<Member | null>(null);
  const [newRole, setNewRole] = useState<Role>("student");
  const [newSemester, setNewSemester] = useState("");
  const [newFullAccess, setNewFullAccess] = useState(false);
  const [newManagesStudents, setNewManagesStudents] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    let isStale = false;
    // Wait for a pause in typing before searching.
    const timer = setTimeout(async () => {
      setIsLoading(true);
      try {
        const query = new URLSearchParams({ search, role, page: String(page), limit: String(PAGE_SIZE) });
        const res = await fetchWithAuth(`/api/users?${query}`);
        if (isStale) return;
        if (!res.success) throw new Error(res.error);
        setMembers((prev) => (page === 1 ? res.data : [...prev, ...res.data]));
        setTotal(res.pagination.total);
        setError(null);
      } catch (err) {
        if (!isStale) setError(err instanceof Error ? err.message : "The list could not be loaded");
      } finally {
        if (!isStale) setIsLoading(false);
      }
    }, 250);
    return () => {
      isStale = true;
      clearTimeout(timer);
    };
  }, [search, role, page]);

  const canEdit = (member: Member) =>
    !member.isTopAdmin && member.id !== me.id && (member.role !== "admin" || me.isTopAdmin);

  const beginEdit = (member: Member) => {
    setEditing(member);
    setNewRole(member.role);
    setNewSemester(member.semester ? String(member.semester) : "");
    setNewFullAccess(member.fullAccess);
    setNewManagesStudents(member.managesStudents);
    setSaveError(null);
  };

  const usesSemester = newRole === "cr" || newRole === "student";

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!editing) return;
    setIsSaving(true);
    setSaveError(null);
    try {
      const saved = await sendWithAuth<Member>("PATCH", "/api/users", {
        id: editing.id,
        ...(isAdmin && { role: newRole, managesStudents: newRole === "cr" && newManagesStudents }),
        semester: usesSemester && newSemester ? Number(newSemester) : null,
        ...(me.isTopAdmin && { fullAccess: newRole === "cr" && newFullAccess }),
      });
      setMembers((prev) => prev.map((member) => (member.id === saved.id ? saved : member)));
      setEditing(null);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "The change could not be saved");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6">
      <div>
        <h1 className="font-serif text-2xl md:text-3xl">{isAdmin ? "Users" : "Students"}</h1>
        <p className="mt-1.5 text-muted-foreground">
          {isAdmin ? "People appear" : "You can change the semester of students. They appear"} here after they sign in for the first time.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_12rem]">
        <label className="flex flex-col gap-1.5">
          <span className="field-label">Name or email</span>
          <span className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input className="pl-9" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
          </span>
        </label>
        {isAdmin && <label className="flex flex-col gap-1.5">
          <span className="field-label">Role</span>
          <select className="field-select" value={role} onChange={(e) => { setRole(e.target.value); setPage(1); }}>
            <option value="">All roles</option>
            {Object.entries(ROLE_LABELS).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </label>}
      </div>

      {error ? (
        <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{error}</p>
      ) : members.length === 0 ? (
        <p className="rounded-xl border border-dashed border-input px-4 py-12 text-center text-muted-foreground">
          {isLoading ? "Loading…" : "Nobody matches."}
        </p>
      ) : (
        <ul className="divide-y overflow-hidden rounded-xl border bg-card">
          {members.map((member) => (
            <li key={member.id} className="flex items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <p className="truncate font-medium">
                  {nameOf(member)}
                  {member.id === me.id && <span className="font-normal text-muted-foreground"> (you)</span>}
                </p>
                <p className="truncate text-sm text-muted-foreground">
                  {member.email}
                  {!member.emailVerified && " (email not verified)"}
                </p>
                {(member.department || member.session) && (
                  <p className="truncate text-sm text-muted-foreground">
                    {[member.department, member.session && `session ${member.session}`].filter(Boolean).join(", ")}
                  </p>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-3">
                <span className="text-right text-sm">
                  <span className="block font-medium">{member.isTopAdmin ? "Top admin" : ROLE_LABELS[member.role]}</span>
                  {member.semester && !member.isTopAdmin && <span className="block text-muted-foreground">Semester {member.semester}{member.fullAccess && ", full access"}</span>}
                  {member.managesStudents && <span className="block text-muted-foreground">Changes student semesters</span>}
                </span>
                {canEdit(member) && (
                  <Button variant="outline" size="sm" aria-label={`Change ${nameOf(member)}`} onClick={() => beginEdit(member)}>
                    Change
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {!error && members.length < total && (
        <Button variant="outline" className="self-center" disabled={isLoading} onClick={() => setPage(page + 1)}>
          Show more
        </Button>
      )}

      <Dialog open={!!editing} onOpenChange={(open) => !open && setEditing(null)}>
        {editing && (
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{nameOf(editing)}</DialogTitle>
              <DialogDescription>{editing.email}</DialogDescription>
            </DialogHeader>
            <form onSubmit={save} className="flex flex-col gap-4">
              {isAdmin && !editing.emailVerified && (
                <p className="rounded-lg bg-accent/10 p-3 text-sm">
                  This email is not verified, so it may not belong to this person. Check with them before giving them a role.
                </p>
              )}
              {isAdmin && <div className="flex flex-col gap-1.5">
                <label htmlFor="user-role" className="field-label">Role</label>
                <select id="user-role" className="field-select" value={newRole} onChange={(e) => setNewRole(e.target.value as Role)}>
                  {(Object.keys(ROLE_LABELS) as Role[])
                    .filter((value) => value !== "admin" || me.isTopAdmin)
                    .map((value) => (
                      <option key={value} value={value}>{ROLE_LABELS[value]}</option>
                    ))}
                </select>
                <p className="text-sm text-muted-foreground">
                  {{
                    student: "Reads notes.",
                    cr: "Adds notes in one semester and edits their own.",
                    teacher: "Adds notes in every semester and edits their own and those of CRs.",
                    admin: "Manages everything, including users.",
                  }[newRole]}
                </p>
              </div>}
              {usesSemester && (
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="user-semester" className="field-label">Semester</label>
                  <select
                    id="user-semester"
                    className="field-select"
                    required={newRole === "cr" || !isAdmin}
                    value={newSemester}
                    onChange={(e) => setNewSemester(e.target.value)}
                  >
                    <option value="">{newRole === "cr" || !isAdmin ? "Select a semester" : "Not chosen"}</option>
                    {SEMESTERS.map(({ number, title }) => (
                      <option key={number} value={number}>{title}</option>
                    ))}
                  </select>
                </div>
              )}
              {newRole === "cr" && me.isTopAdmin && (
                <label className="flex cursor-pointer items-start gap-3 rounded-lg border p-3">
                  <input
                    type="checkbox"
                    className="mt-1 size-4 shrink-0 accent-primary"
                    checked={newFullAccess}
                    onChange={(e) => setNewFullAccess(e.target.checked)}
                  />
                  <span>
                    <span className="block text-sm font-medium">Full access to this semester</span>
                    <span className="block text-sm text-muted-foreground">
                      Can create, edit and delete every folder and note in it, including those added by others.
                    </span>
                  </span>
                </label>
              )}
              {newRole === "cr" && isAdmin && (
                <label className="flex cursor-pointer items-start gap-3 rounded-lg border p-3">
                  <input
                    type="checkbox"
                    className="mt-1 size-4 shrink-0 accent-primary"
                    checked={newManagesStudents}
                    onChange={(e) => setNewManagesStudents(e.target.checked)}
                  />
                  <span>
                    <span className="block text-sm font-medium">Can change student semesters</span>
                    <span className="block text-sm text-muted-foreground">
                      Sees all students with their emails, and can move any of them to another semester.
                    </span>
                  </span>
                </label>
              )}
              {editing.fullAccess && !me.isTopAdmin && (
                <p className="text-sm text-muted-foreground">
                  This CR has full access. Changing their role or semester ends it, and only the top admin can give it back.
                </p>
              )}
              {saveError && <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{saveError}</p>}
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setEditing(null)}>Cancel</Button>
                <Button type="submit" variant="accent" disabled={isSaving}>
                  {isSaving && <Loader2 className="animate-spin" />} Save
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}
