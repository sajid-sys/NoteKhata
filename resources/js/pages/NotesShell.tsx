"use client";

import { useState, useMemo, useEffect, useCallback, useRef } from "react";
import Link from "next/link";
import { useCanGoBack, usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  Calendar,
  Check,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FileText,
  Flag,
  Folder,
  FolderInput,
  FolderPlus,
  GraduationCap,
  History,
  LayoutGrid,
  Layers,
  Loader2,
  Lock,
  LogOut,
  Pencil,
  Plus,
  Search,
  Settings,
  Share2,
  Trash2,
  UserRound,
  Users,
  X,
} from "lucide-react";
import {
  confirmEmail,
  getCurrentUser,
  onUserChange,
  register,
  resendConfirmation,
  signIn,
  SignInError,
  signOut,
  type User,
} from "@/lib/auth";
import { driveIdFrom, fetchWithAuth, getAuthHeaders, sendWithAuth, type Member, type ProfileChanges } from "@/lib/api";
import { EditNoteDialog, NoteHistoryDialog } from "@/components/notes/NoteDialogs";
import { NotificationBell } from "@/components/notes/NotificationBell";
import { ProfilePage } from "@/components/notes/ProfilePage";
import { ReportDialog } from "@/components/notes/ReportDialog";
import { ReportsPage } from "@/components/notes/ReportsPage";
import { UsersPage } from "@/components/notes/UsersPage";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ActionMenu, MenuItem } from "@/components/ui/menu";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import {
  SEMESTERS,
  buildNotesHref,
  normalizeResourceType,
  parseNotesPath,
  semesterLabelFromParam,
  semesterNumberFromLabel,
  semesterTitle,
  type NotesTarget,
  type NotesView,
} from "@/lib/notesRoutes";

// Interfaces for our Academic Platform database
interface DocFile {
  id: string;
  title: string;
  subject: string;
  department: "CSE" | "EEE" | "Civil" | "Mechanical";
  year: "1st Year" | "2nd Year" | "3rd Year" | "4th Year";
  type: "Notes" | "Questions" | "Hand Note" | "Others Campus Note";
  uploadedBy: string;
  uploadDate: string;
  driveId: string; // Google Drive File ID
  color: "blue" | "yellow" | "grey" | "red" | "green";
  size?: string;
  folderId?: string | null;
  canManage?: boolean;
  canDelete?: boolean;
  canReport?: boolean;
  breadcrumbs?: { id: string; name: string }[];
}

interface DocFolder {
  id: string;
  name: string;
  department: "CSE" | "EEE" | "Civil" | "Mechanical";
  year: "1st Year" | "2nd Year" | "3rd Year" | "4th Year";
  color: "blue" | "yellow" | "grey" | "red" | "green";
  filesCount: number;
  parentId?: string | null;
  courseCode?: string | null;
  courseTitle?: string | null;
  canManage?: boolean;
  canContribute?: boolean;
}

const initialFolders: DocFolder[] = [];
const initialFiles: DocFile[] = [];

const NAV_ITEMS = [
  { id: "dashboard", label: "Dashboard", icon: LayoutGrid },
  { id: "files", label: "Files", icon: Folder },
  { id: "courses", label: "Courses", icon: Layers },
  { id: "calendar", label: "Calendar", icon: Calendar },
  { id: "settings", label: "Settings", icon: Settings },
] as const;
const PROFILE_ITEM = { id: "profile", label: "Profile", icon: UserRound } as const;
const REPORTS_ITEM = { id: "reports", label: "Reports", icon: Flag } as const;
const USERS_ITEM = { id: "users", label: "Users", icon: Users } as const;

const TYPE_LABELS: Record<DocFile["type"], string> = {
  Notes: "Lecture notes",
  Questions: "Question paper",
  "Hand Note": "Hand notes",
  "Others Campus Note": "Other campus notes",
};

const CALENDAR_EVENTS = [
  { day: 1, course: "Philosophy", title: "Maslow's Pyramid Essay Due (100 pts)", detail: "Prof. Smith, submit in Room 204" },
  { day: 2, course: "Industrial Design", title: "Project Critique Session (Midterm presentation)", detail: "Prof. Whitman, bring scale model" },
  { day: 26, course: "CRT Notes", title: "Week 5 CRT notes collection & MCQ test", detail: "Prof. Jenkins, online test portal" },
];

const COLOR_STYLES = {
  blue: { icon: "text-blue-600 dark:text-blue-400", bar: "bg-blue-500", badge: "bg-blue-50 text-blue-800 dark:bg-blue-950 dark:text-blue-200" },
  yellow: { icon: "text-amber-600 dark:text-amber-400", bar: "bg-amber-500", badge: "bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-200" },
  red: { icon: "text-rose-600 dark:text-rose-400", bar: "bg-rose-500", badge: "bg-rose-50 text-rose-800 dark:bg-rose-950 dark:text-rose-200" },
  green: { icon: "text-emerald-600 dark:text-emerald-400", bar: "bg-emerald-500", badge: "bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200" },
  grey: { icon: "text-slate-600 dark:text-slate-400", bar: "bg-slate-500", badge: "bg-slate-50 text-slate-800 dark:bg-slate-950 dark:text-slate-200" },
};
const colorStyle = (color: string) => COLOR_STYLES[color as keyof typeof COLOR_STYLES] ?? COLOR_STYLES.grey;

const formatDate = (value: string) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Unknown"
    : date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
};

function ListSkeleton({ rows }: { rows: number }) {
  return (
    <div role="status" aria-label="Loading" className="flex flex-col gap-2">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="h-16 animate-pulse rounded-xl bg-muted" />
      ))}
    </div>
  );
}

interface SemesterCourse { code: string; title: string; department: string; creditHours: number; instructor?: string; semesterLabel?: string; }
interface SemesterDoc { label: string; year: string; semNumber: number; }

const yearFromSemester = (semester: string | null): string =>
  SEMESTERS.find((s) => s.label === semester)?.year ?? "All";

// Courses to show: from DB if found, else fallback static
// Source: University of Dhaka — B.Sc. in CSE Syllabus (Session 2019-20)
const staticCoursesBySemester: Record<string, SemesterCourse[]> = {
  "1st Year 1st Semester": [
    { code: "CSE-1101", title: "Fundamentals of Computers and Computing", department: "CSE", creditHours: 2 },
    { code: "CSE-1102", title: "Discrete Mathematics", department: "CSE", creditHours: 3 },
    { code: "EEE-1103", title: "Electrical Circuits", department: "EEE", creditHours: 3 },
    { code: "CHE-1104", title: "Chemistry", department: "CSE", creditHours: 3 },
    { code: "MATH-1105", title: "Differential and Integral Calculus", department: "CSE", creditHours: 3 },
    { code: "SS-1106",   title: "Government and Public Administration", department: "CSE", creditHours: 2 },
    { code: "CSE-1111", title: "Fundamentals of Computers and Computing Lab", department: "CSE", creditHours: 1.5 },
    { code: "EEE-1113", title: "Electrical Circuits Lab", department: "EEE", creditHours: 1.5 },
    { code: "CHE-1114", title: "Chemistry Lab", department: "CSE", creditHours: 1.5 },
  ],
  "1st Year 2nd Semester": [
    { code: "CSE-1201", title: "Fundamentals of Programming", department: "CSE", creditHours: 3 },
    { code: "CSE-1202", title: "Digital Logic Design", department: "CSE", creditHours: 3 },
    { code: "PHY-1203", title: "Physics", department: "CSE", creditHours: 3 },
    { code: "MATH-1204", title: "Methods of Integration, Differential Equations and Series", department: "CSE", creditHours: 3 },
    { code: "ENG-1205",  title: "Developing English Language Skills", department: "CSE", creditHours: 2 },
    { code: "CSE-1211",  title: "Fundamentals of Programming Lab", department: "CSE", creditHours: 3 },
    { code: "CSE-1212",  title: "Digital Logic Design Lab", department: "CSE", creditHours: 1.5 },
    { code: "PHY-1213",  title: "Physics Lab", department: "CSE", creditHours: 1.5 },
    { code: "ENG-1215",  title: "Developing English Language Skills Lab", department: "CSE", creditHours: 1.5 },
  ],
  "2nd Year 3rd Semester": [
    { code: "CSE-2101",  title: "Data Structures and Algorithms", department: "CSE", creditHours: 3 },
    { code: "CSE-2102",  title: "Object Oriented Programming", department: "CSE", creditHours: 3 },
    { code: "CSE-2103",  title: "Digital Electronics and Pulse Technique", department: "CSE", creditHours: 3 },
    { code: "EEE-2104",  title: "Electronic Devices and Circuits", department: "EEE", creditHours: 3 },
    { code: "MATH-2105", title: "Linear Algebra", department: "CSE", creditHours: 3 },
    { code: "SS-2106",   title: "Bangladesh Studies", department: "CSE", creditHours: 2 },
    { code: "CSE-2111",  title: "Data Structures and Algorithms Lab", department: "CSE", creditHours: 1.5 },
    { code: "CSE-2112",  title: "Object Oriented Programming Lab", department: "CSE", creditHours: 1.5 },
    { code: "CSE-2113",  title: "Digital Electronics and Pulse Technique Lab", department: "CSE", creditHours: 1.5 },
    { code: "EEE-2114",  title: "Electronic Devices and Circuits Lab", department: "EEE", creditHours: 0.75 },
  ],
  "2nd Year 4th Semester": [
    { code: "CSE-2201", title: "Database Management Systems-I", department: "CSE", creditHours: 3 },
    { code: "CSE-2202", title: "Design and Analysis of Algorithms-I", department: "CSE", creditHours: 3 },
    { code: "CSE-2203", title: "Data and Telecommunication", department: "CSE", creditHours: 3 },
    { code: "CSE-2204", title: "Computer Architecture and Organization", department: "CSE", creditHours: 3 },
    { code: "CSE-2205", title: "Introduction to Mechatronics", department: "CSE", creditHours: 2 },
    { code: "CSE-2211", title: "Database Management Systems-I Lab", department: "CSE", creditHours: 1.5 },
    { code: "CSE-2212", title: "Design and Analysis of Algorithms-I Lab", department: "CSE", creditHours: 1.5 },
    { code: "CSE-2213", title: "Data and Telecommunication Lab", department: "CSE", creditHours: 0.75 },
    { code: "CSE-2216", title: "Application Development Lab", department: "CSE", creditHours: 1.5 },
  ],
  "3rd Year 5th Semester": [
    { code: "CSE-3101",  title: "Computer Networking", department: "CSE", creditHours: 3 },
    { code: "CSE-3102",  title: "Software Engineering", department: "CSE", creditHours: 3 },
    { code: "CSE-3103",  title: "Microprocessor and Microcontroller", department: "CSE", creditHours: 3 },
    { code: "CSE-3104",  title: "Database Management Systems-II", department: "CSE", creditHours: 3 },
    { code: "MATH-3105", title: "Multivariable Calculus and Geometry", department: "CSE", creditHours: 3 },
    { code: "CSE-3111",  title: "Computer Networking Lab", department: "CSE", creditHours: 1.5 },
    { code: "CSE-3112",  title: "Software Engineering Lab", department: "CSE", creditHours: 0.75 },
    { code: "CSE-3113",  title: "Microprocessor and Assembly Language Lab", department: "CSE", creditHours: 1.5 },
    { code: "CSE-3116",  title: "Microcontroller Lab", department: "CSE", creditHours: 0.75 },
  ],
  "3rd Year 6th Semester": [
    { code: "CSE-3201",  title: "Operating Systems", department: "CSE", creditHours: 3 },
    { code: "CSE-3202",  title: "Numerical Methods", department: "CSE", creditHours: 3 },
    { code: "CSE-3203",  title: "Design and Analysis of Algorithms-II", department: "CSE", creditHours: 3 },
    { code: "CSE-3204",  title: "Formal Language, Automata and Computability", department: "CSE", creditHours: 3 },
    { code: "STAT-3205", title: "Introduction to Probability and Statistics", department: "CSE", creditHours: 3 },
    { code: "CSE-3211",  title: "Operating Systems Lab", department: "CSE", creditHours: 1.5 },
    { code: "CSE-3212",  title: "Numerical Methods Lab", department: "CSE", creditHours: 0.75 },
    { code: "CSE-3216",  title: "Software Design Patterns Lab", department: "CSE", creditHours: 1.5 },
    { code: "ENG-3217",  title: "Technical Writing and Presentation Lab", department: "CSE", creditHours: 0.75 },
  ],
  "4th Year 7th Semester": [
    { code: "CSE-4101",  title: "Artificial Intelligence", department: "CSE", creditHours: 3 },
    { code: "CSE-4102",  title: "Mathematical and Statistical Analysis for Engineers", department: "CSE", creditHours: 3 },
    { code: "SS-4103",   title: "Entrepreneurship for IT Business", department: "CSE", creditHours: 2 },
    { code: "CSE-4XXX",  title: "Option-I (Elective)", department: "CSE", creditHours: 3 },
    { code: "CSE-4XXX",  title: "Option-II (Elective)", department: "CSE", creditHours: 3 },
    { code: "CSE-4111",  title: "Artificial Intelligence Lab", department: "CSE", creditHours: 1.5 },
    { code: "CSE-4XXX",  title: "Option-I Lab", department: "CSE", creditHours: 1.5 },
    { code: "CSE-4113",  title: "Internet Programming Lab", department: "CSE", creditHours: 1.5 },
    { code: "CSE-4114",  title: "Project (Phase I)", department: "CSE", creditHours: 2 },
  ],
  "4th Year 8th Semester": [
    { code: "ECO-4201",  title: "Economics", department: "CSE", creditHours: 2 },
    { code: "CSE-4202",  title: "Society and Technology", department: "CSE", creditHours: 2 },
    { code: "SS-4203",   title: "Engineering Ethics", department: "CSE", creditHours: 2 },
    { code: "CSE-4XXX",  title: "Option-III (Elective)", department: "CSE", creditHours: 3 },
    { code: "CSE-4XXX",  title: "Option-IV (Elective)", department: "CSE", creditHours: 3 },
    { code: "CSE-4XXX",  title: "Option-III Lab", department: "CSE", creditHours: 1.5 },
    { code: "CSE-4214",  title: "Project (Phase II)", department: "CSE", creditHours: 4 },
  ],
};

// A course as a value in the "Move folder" list, and back to API fields.
const courseTarget = (code: string, title?: string | null) => `course:${JSON.stringify([code, title ?? null])}`;
const folderDestination = (target: string | null) => {
  if (target?.startsWith("course:")) {
    const [courseCode, courseTitle] = JSON.parse(target.slice("course:".length));
    return { parentId: null, courseCode, courseTitle };
  }
  return { parentId: target === "root" ? null : target };
};

export default function NotesShell({ children }: { children?: React.ReactNode }) {
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isDark, setIsDark] = useState(() => document.documentElement.classList.contains("dark"));
  const toggleDark = () => {
    const next = !isDark;
    document.documentElement.classList.toggle("dark", next);
    localStorage.setItem("theme", next ? "dark" : "light");
    setIsDark(next);
  };

  // ─── Routing ────────────────────────────────────────────────────
  // The URL is the single source of truth for *where* the user is:
  // view, folder, course and semester are all derived from it, so refresh,
  // back/forward and shared links always land on the same screen.
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const route = useMemo(() => parseNotesPath(pathname), [pathname]);
  const activeTab: NotesView = route.view;
  const selectedFolderId = route.folderId;
  const selectedSemester = semesterLabelFromParam(searchParams.get("sem"));
  const semesterNumber = semesterNumberFromLabel(selectedSemester);
  const courseTitleParam = searchParams.get("title");
  const typeParam = searchParams.get("type");
  // What the file browser lists: a folder, a course's folders, or the root.
  const courseCodeParam = route.courseCode;
  const isDashboard = activeTab === "dashboard"; // lists the newest notes of all folders
  const directoryKey = isDashboard ? "recent" : selectedFolderId ?? (courseCodeParam ? `course:${courseCodeParam}:${courseTitleParam ?? ""}` : null);
  const directoryFilesUrl = isDashboard ? "/api/files?limit=3" : `/api/files?folderId=${selectedFolderId || "null"}`;
  const directoryFoldersUrl =
    "/api/folders?" +
    new URLSearchParams(
      isDashboard
        ? { limit: "3" }
        : selectedFolderId || !courseCodeParam
        ? { parentId: selectedFolderId ?? "null" }
        : { courseCode: courseCodeParam, courseTitle: courseTitleParam ?? "" }
    );
  const contentRef = useRef<HTMLDivElement | null>(null);

  /** Href for a portal destination, carrying the selected semester along. */
  const hrefFor = useCallback(
    (target: NotesTarget) => buildNotesHref(target, { sem: semesterNumber }),
    [semesterNumber]
  );

  /** Push a new history entry so Back/Forward walk through the portal. */
  const navigate = useCallback(
    (target: NotesTarget) => router.push(hrefFor(target), { scroll: false }),
    [router, hrefFor]
  );

  const canGoBack = useCanGoBack();

  /** Semester is a filter, not a destination: replace, don't stack history. */
  const setSelectedSemester = useCallback(
    (label: string | null) => {
      const params = new URLSearchParams(searchParams.toString());
      const n = semesterNumberFromLabel(label);
      if (n) params.set("sem", String(n));
      else params.delete("sem");
      const qs = params.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [router, pathname, searchParams]
  );

  // The content panel (not the window) is the scroll container, so reset it
  // ourselves when moving to a different screen.
  useEffect(() => {
    contentRef.current?.scrollTo({ top: 0 });
  }, [pathname]);

  // Database State
  const [folders, setFolders] = useState<DocFolder[]>(initialFolders);
  const [files, setFiles] = useState<DocFile[]>(initialFiles);

  // Files View Search & Filtering States
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCourse, setSelectedCourse] = useState<string>("All");
  const [selectedYear, setSelectedYear] = useState<string>("All");
  const [selectedType, setSelectedType] = useState<string>(() => normalizeResourceType(typeParam) ?? "All");
  const [sortBy, setSortBy] = useState<string>("date-newest");
  // Display name of the open folder (derived from the API breadcrumbs)
  const [selectedFolder, setSelectedFolder] = useState<string | null>(null);

  // Deep links such as /notes/files?type=Questions preselect the type filter.
  // (Adjust-state-on-change during render, as recommended by React, instead
  // of an effect: https://react.dev/learn/you-might-not-need-an-effect)
  const [appliedTypeParam, setAppliedTypeParam] = useState(typeParam);
  if (typeParam !== appliedTypeParam) {
    setAppliedTypeParam(typeParam);
    const type = normalizeResourceType(typeParam);
    if (type) setSelectedType(type);
  }

  // Sign-in state
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [isAuthLoading, setIsAuthLoading] = useState(true);
  const [isAuthOpen, setIsAuthOpen] = useState(false);
  const [authMode, setAuthMode] = useState<"signin" | "signup">("signin");
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authName, setAuthName] = useState("");
  const [authError, setAuthError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  // The address still waiting for the code from its confirmation email.
  const [unconfirmedEmail, setUnconfirmedEmail] = useState<string | null>(null);
  const [authCode, setAuthCode] = useState("");
  const [isCheckingCode, setIsCheckingCode] = useState(false);

  // Role and semester of the signed-in person. The server decides what they
  // may do; this only hides what they cannot use.
  const [me, setMe] = useState<Member | null>(null);
  const myName = me?.name || currentUser?.displayName;
  const isAdmin = me?.role === "admin";
  // The top admin can let a CR manage the folders of their own semester
  const canManageFolders = isAdmin || !!me?.fullAccess;
  // An admin can let a CR change the semester of students on the Users page
  const seesUsers = isAdmin || !!me?.managesStudents;
  const canUpload = !!me && me.role !== "student";
  const [isSemesterAskOpen, setIsSemesterAskOpen] = useState(false);
  const [accountMessage, setAccountMessage] = useState<string | null>(null);

  const loadMe = useCallback(async (changes: ProfileChanges = {}) => {
    const uid = getCurrentUser()?.uid;
    const member = await sendWithAuth<Member>("POST", "/api/me", changes);
    // Ignore an answer that arrives after someone else signed in.
    if (uid === getCurrentUser()?.uid) setMe(member);
    return member;
  }, []);

  useEffect(() => {
    setMe(null);
    setAccountMessage(null);
    setIsSemesterAskOpen(false);
    if (!currentUser) return;
    loadMe()
      .then((member) => setIsSemesterAskOpen(member.role === "student" && !member.semester))
      .catch((err) => console.error("Failed to load the account:", err));
  }, [currentUser?.uid, loadMe]);

  // Reports this person still has to check, shown in the menu
  const [waitingReports, setWaitingReports] = useState(0);
  const loadWaitingReports = useCallback(async () => {
    const uid = getCurrentUser()?.uid;
    const res = await fetchWithAuth("/api/reports?box=inbox&state=waiting&limit=1");
    if (res.success && uid === getCurrentUser()?.uid) setWaitingReports(res.pagination.total);
  }, []);
  useEffect(() => {
    setWaitingReports(0);
    if (me && me.role !== "student") loadWaitingReports().catch((err) => console.error("Failed to count the reports:", err));
  }, [me?.id, me?.role, me?.semester, loadWaitingReports]);

  // Goes up when a notification opens the reports, so the page loads them again
  const [reportsVisit, setReportsVisit] = useState(0);
  const openNotice = (href: string) => {
    if (href.startsWith("/notes/reports")) setReportsVisit((visit) => visit + 1);
    else resetFileFilters();
    router.push(href, { scroll: false });
  };

  const chooseMySemester = async (number: number) => {
    try {
      await loadMe({ semester: number });
      setIsSemesterAskOpen(false);
      setAccountMessage(null);
    } catch (err) {
      setAccountMessage(err instanceof Error ? err.message : "The semester could not be saved");
    }
  };

  useEffect(() => onUserChange((user) => {
    setCurrentUser(user);
    setIsAuthLoading(false);
  }), []);

  const showAuthError = (err: unknown) => {
    setAuthError(err instanceof Error ? err.message : "An authentication error occurred");
  };

  const closeAuth = () => {
    setIsAuthOpen(false);
    setUnconfirmedEmail(null);
    setAuthEmail("");
    setAuthPassword("");
    setAuthName("");
    setAuthCode("");
  };

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthNotice(null);
    setUnconfirmedEmail(null);
    try {
      if (authMode === "signin") {
        await signIn(authEmail, authPassword);
      } else if (!(await register(authEmail, authPassword, authName))) {
        setAuthMode("signin");
        setAuthPassword("");
        setAuthCode("");
        setUnconfirmedEmail(authEmail);
        return;
      }
      closeAuth();
    } catch (err) {
      if (err instanceof SignInError && err.needsConfirmation) {
        setAuthCode("");
        setUnconfirmedEmail(authEmail);
      }
      showAuthError(err);
    }
  };

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!unconfirmedEmail || isCheckingCode) return;
    setAuthError(null);
    setAuthNotice(null);
    setIsCheckingCode(true);
    try {
      await confirmEmail(unconfirmedEmail, authCode);
      closeAuth();
    } catch (err) {
      showAuthError(err);
    } finally {
      setIsCheckingCode(false);
    }
  };

  const handleResend = async () => {
    if (!unconfirmedEmail) return;
    setAuthError(null);
    setAuthNotice(null);
    try {
      await resendConfirmation(unconfirmedEmail);
      setAuthCode("");
      setAuthNotice("New code sent. Use the one in the latest email.");
    } catch (err) {
      showAuthError(err);
    }
  };

  const handleSignOut = async () => {
    try {
      await signOut();
    } catch (err) {
      console.error("Sign out error", err);
    }
  };

  // File Preview Modal State
  const [previewFile, setPreviewFile] = useState<DocFile | null>(null);

  // Contribute Modal Form State
  const [isContributeOpen, setIsContributeOpen] = useState(false);
  const [newFileTitle, setNewFileTitle] = useState("");
  const [newFileCourse, setNewFileCourse] = useState("");
  const [newFileFolderId, setNewFileFolderId] = useState("");
  const [newFileDept, setNewFileDept] = useState<"CSE" | "EEE" | "Civil" | "Mechanical">("CSE");
  const [newFileYear, setNewFileYear] = useState<"1st Year" | "2nd Year" | "3rd Year" | "4th Year">("2nd Year");
  const [newFileType, setNewFileType] = useState<"Notes" | "Questions" | "Hand Note" | "Others Campus Note">("Notes");
  const [newFileDriveId, setNewFileDriveId] = useState("");
  const [newFileUploader, setNewFileUploader] = useState("");
  const [isSubmitSuccess, setIsSubmitSuccess] = useState(false);

  // Keep `selectedYear` in sync with the semester in the URL so folder/file
  // filters immediately reflect the chosen semester without extra clicks.
  useEffect(() => {
    setSelectedYear(yearFromSemester(selectedSemester));
  }, [selectedSemester]);

  // Semester & Course API State
  const [dbSemesters, setDbSemesters] = useState<SemesterDoc[]>([]);
  const [dbCourses, setDbCourses] = useState<SemesterCourse[]>([]);

  // Add Semester Modal State
  const [isAddSemesterOpen, setIsAddSemesterOpen] = useState(false);
  const [addSemLabel, setAddSemLabel] = useState("");
  const [addSemYear, setAddSemYear] = useState("1st Year");
  const [addSemNumber, setAddSemNumber] = useState(1);
  const [addSemCourses, setAddSemCourses] = useState<SemesterCourse[]>([
    { code: "", title: "", department: "CSE", creditHours: 3, instructor: "" },
  ]);
  const [addSemLoading, setAddSemLoading] = useState(false);
  const [addSemSuccess, setAddSemSuccess] = useState(false);

  // Add Folder Modal State
  const [isAddFolderOpen, setIsAddFolderOpen] = useState(false);
  const [addFolderLabel, setAddFolderLabel] = useState("");
  const [addFolderCourse, setAddFolderCourse] = useState("");
  const [addFolderDept, setAddFolderDept] = useState<"CSE" | "EEE" | "Civil" | "Mechanical">("CSE");
  const [addFolderYear, setAddFolderYear] = useState<"1st Year" | "2nd Year" | "3rd Year" | "4th Year">("2nd Year");
  const [addFolderColor, setAddFolderColor] = useState<"blue" | "yellow" | "grey" | "red" | "green">("blue");
  const [addFolderLoading, setAddFolderLoading] = useState(false);
  const [addFolderSuccess, setAddFolderSuccess] = useState(false);
  const [isRenameFolderOpen, setIsRenameFolderOpen] = useState(false);
  const [renameFolderId, setRenameFolderId] = useState<string | null>(null);
  const [renameFolderName, setRenameFolderName] = useState("");
  const [renameFolderLoading, setRenameFolderLoading] = useState(false);

  // Hierarchical Folder States
  const [breadcrumbs, setBreadcrumbs] = useState<{ id: string; name: string }[]>([]);
  // Why the server keeps this place closed to the viewer, if it does
  const [locked, setLocked] = useState<"sign-in" | "choose-semester" | "semester" | null>(null);
  const [folderCourse, setFolderCourse] = useState<{ code: string; title: string | null } | null>(null);
  const [allFoldersList, setAllFoldersList] = useState<DocFolder[]>([]);
  const [isFoldersListLoading, setIsFoldersListLoading] = useState(false);
  const [isDirectoryLoading, setIsDirectoryLoading] = useState(false);
  // Folder id whose contents were last loaded (undefined until the first load)
  const [loadedDirectoryId, setLoadedDirectoryId] = useState<string | null | undefined>(undefined);

  // Move Folder Modal States
  const [isMoveFolderOpen, setIsMoveFolderOpen] = useState(false);
  const [moveFolderId, setMoveFolderId] = useState<string | null>(null);
  const [moveFolderTargetId, setMoveFolderTargetId] = useState<string | null>(null);

  const [editingNote, setEditingNote] = useState<DocFile | null>(null);
  const [historyNote, setHistoryNote] = useState<DocFile | null>(null);
  const [reportingNote, setReportingNote] = useState<DocFile | null>(null);

  // Fetch all folders flat for move lists and selectors
  const fetchAllFolders = async () => {
    setIsFoldersListLoading(true);
    try {
      const res = await fetchWithAuth("/api/folders?limit=200");
      if (res.success) {
        setAllFoldersList(res.data);
      }
    } catch (err) {
      console.error("Failed to fetch folders list:", err);
    } finally {
      setIsFoldersListLoading(false);
    }
  };

  // Load directory contents dynamically
  useEffect(() => {
    // Back/forward can switch folders faster than the API answers; ignore
    // responses that belong to a directory we already left.
    let isStale = false;

    const fetchDirectory = async () => {
      setIsDirectoryLoading(true);
      try {
        let foldersUrl = "/api/folders";
        let filesUrl = "/api/files";

        if (searchQuery.trim()) {
          foldersUrl += `?search=${encodeURIComponent(searchQuery)}`;
          filesUrl += `?search=${encodeURIComponent(searchQuery)}`;
        } else {
          foldersUrl = directoryFoldersUrl;
          filesUrl = directoryFilesUrl;
        }

        const [foldersRes, filesRes] = await Promise.all([
          fetchWithAuth(foldersUrl),
          fetchWithAuth(filesUrl),
        ]);
        if (isStale) return;

        if (foldersRes.success) {
          setFolders(foldersRes.data);
          setFolderCourse(foldersRes.course ?? null);
          setLocked(foldersRes.locked ?? null);
          if (foldersRes.breadcrumbs) {
            setBreadcrumbs(foldersRes.breadcrumbs);
            if (foldersRes.breadcrumbs.length > 0) {
              const activeFolder = foldersRes.breadcrumbs[foldersRes.breadcrumbs.length - 1];
              setSelectedFolder(activeFolder.name);
            } else {
              setSelectedFolder(null);
            }
          } else {
            setBreadcrumbs([]);
            setSelectedFolder(null);
          }
        }
        if (filesRes.success) {
          setFiles(filesRes.data);
        }
        if (!searchQuery.trim()) setLoadedDirectoryId(directoryKey);
      } catch (err) {
        console.error("Failed to load directory content:", err);
      } finally {
        if (!isStale) setIsDirectoryLoading(false);
      }
    };

    fetchDirectory();
    return () => {
      isStale = true;
    };
    // The uid reloads the permissions after signing in or out.
  }, [selectedFolderId, directoryKey, directoryFoldersUrl, searchQuery, currentUser?.uid, me?.role, me?.semester, me?.fullAccess]);

  const handleAddFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addFolderLabel || !addFolderCourse) return;
    // Same course as the open folder: goes inside it. Otherwise: top of the course.
    const destination = addFolderCourse === currentCourseTarget && selectedFolderId
      ? { parentId: selectedFolderId }
      : folderDestination(addFolderCourse);
    setAddFolderLoading(true);
    try {
      const headers = {
        "Content-Type": "application/json",
        ...(await getAuthHeaders()),
      };
      const res = await fetch("/api/folders", {
        method: "POST",
        headers,
        body: JSON.stringify({
          name: addFolderLabel,
          department: addFolderDept,
          year: addFolderYear,
          color: addFolderColor,
          ...destination,
        }),
      });
      const json = await res.json();
      if (!json.success) throw new Error(json.error);

      // Re-fetch current directory folders
      const foldersUrl = directoryFoldersUrl;
      const foldersRes = await fetchWithAuth(foldersUrl);
      if (foldersRes.success) setFolders(foldersRes.data);

      setAddFolderSuccess(true);
      setTimeout(() => {
        setAddFolderSuccess(false);
        setIsAddFolderOpen(false);
        setAddFolderLabel("");
        setAddFolderDept("CSE");
        setAddFolderYear("2nd Year");
        setAddFolderColor("blue");
        // Show the folder if it went to another course than the one on screen
        if (addFolderCourse !== currentCourseTarget && "courseCode" in destination) {
          navigate({ view: "course", courseCode: destination.courseCode, courseTitle: destination.courseTitle });
        }
      }, 1500);
    } catch (err: any) {
      alert(err.message || "Failed to add folder");
    } finally {
      setAddFolderLoading(false);
    }
  };

  const openFolder = (folder: { id: string; name: string }) => {
    setSelectedFolder(folder.name); // optimistic title until breadcrumbs load
    navigate({ view: "files", folderId: folder.id });
  };

  /** Leave the current folder and return to the root of the file browser. */
  const clearFolderSelection = () => {
    setSelectedFolder(null);
    navigate({ view: "files" });
  };

  const getFolderShareLink = (folder: DocFolder) => {
    if (typeof window === "undefined") return "";
    // Share links are semester-agnostic: the folder is the destination.
    return `${window.location.origin}${buildNotesHref({ view: "files", folderId: folder.id })}`;
  };

  const handleShareFolder = async (folder: DocFolder) => {
    const link = getFolderShareLink(folder);
    if (!link) return;

    await navigator.clipboard.writeText(link);
  };

  const beginRenameFolder = (folder: DocFolder) => {
    setRenameFolderId(folder.id);
    setRenameFolderName(folder.name);
    setIsRenameFolderOpen(true);
  };

  const handleRenameFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renameFolderId || !renameFolderName.trim()) return;

    setRenameFolderLoading(true);
    try {
      const headers = {
        "Content-Type": "application/json",
        ...(await getAuthHeaders()),
      };
      const response = await fetch("/api/folders", {
        method: "PATCH",
        headers,
        body: JSON.stringify({ id: renameFolderId, name: renameFolderName.trim() }),
      });

      const json = await response.json();
      if (!json.success) throw new Error(json.error);

      setFolders((prev) => prev.map((folder) => (folder.id === renameFolderId ? json.data : folder)));
      setSelectedFolder((current) => (current && current === folders.find((folder) => folder.id === renameFolderId)?.name ? json.data.name : current));
      setIsRenameFolderOpen(false);
      setRenameFolderId(null);
      setRenameFolderName("");
    } catch (err: any) {
      alert(err.message || "Failed to rename folder");
    } finally {
      setRenameFolderLoading(false);
    }
  };

  const handleDeleteFolder = async (folder: DocFolder) => {
    const confirmed = window.confirm(`Delete ${folder.name}? This will delete all subfolders and notes recursively. This cannot be undone.`);
    if (!confirmed) return;

    try {
      const headers = {
        "Content-Type": "application/json",
        ...(await getAuthHeaders()),
      };
      const response = await fetch("/api/folders", {
        method: "DELETE",
        headers,
        body: JSON.stringify({ id: folder.id }),
      });

      const json = await response.json();
      if (!json.success) throw new Error(json.error);

      setFolders((prev) => prev.filter((item) => item.id !== folder.id));
      // If the open folder (or one of its ancestors) was deleted, step out to
      // the deleted folder's parent so we never sit on a dead URL.
      if (selectedFolderId === folder.id || breadcrumbs.some((crumb) => crumb.id === folder.id)) {
        navigate({ view: "files", folderId: folder.parentId ?? null });
      }
    } catch (err: any) {
      alert(err.message || "Failed to delete folder");
    }
  };

  const handleDeleteFile = async (file: DocFile) => {
    const confirmed = window.confirm(`Delete note "${file.title}"? This cannot be undone.`);
    if (!confirmed) return;

    try {
      const headers = {
        "Content-Type": "application/json",
        ...(await getAuthHeaders()),
      };
      const response = await fetch("/api/files", {
        method: "DELETE",
        headers,
        body: JSON.stringify({ id: file.id }),
      });

      const json = await response.json();
      if (!json.success) throw new Error(json.error);

      setFiles((prev) => prev.filter((item) => item.id !== file.id));
      if (file.folderId) {
        setFolders((prev) =>
          prev.map((f) =>
            f.id === file.folderId ? { ...f, filesCount: Math.max(0, f.filesCount - 1) } : f
          )
        );
      }
    } catch (err: any) {
      alert(err.message || "Failed to delete note");
    }
  };

  const handleMoveFolderSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!moveFolderId) return;

    try {
      const headers = {
        "Content-Type": "application/json",
        ...(await getAuthHeaders()),
      };
      const response = await fetch("/api/folders", {
        method: "PATCH",
        headers,
        body: JSON.stringify({
          id: moveFolderId,
          ...folderDestination(moveFolderTargetId),
        }),
      });

      const json = await response.json();
      if (!json.success) throw new Error(json.error);

      // Refresh current directory
      if (selectedFolderId === moveFolderId) {
        clearFolderSelection();
      } else {
        const foldersUrl = directoryFoldersUrl;
        const foldersRes = await fetchWithAuth(foldersUrl);
        if (foldersRes.success) setFolders(foldersRes.data);
      }
      setIsMoveFolderOpen(false);
      setMoveFolderId(null);
      setMoveFolderTargetId(null);
    } catch (err: any) {
      alert(err.message || "Failed to move folder");
    }
  };

  // Files and folders on screen, after a note was added or changed
  const reloadDirectory = async () => {
    const search = searchQuery.trim() ? `search=${encodeURIComponent(searchQuery)}` : null;
    const [foldersRes, filesRes] = await Promise.all([
      fetchWithAuth(search ? `/api/folders?${search}` : directoryFoldersUrl),
      fetchWithAuth(search ? `/api/files?${search}` : directoryFilesUrl),
    ]);
    if (foldersRes.success) setFolders(foldersRes.data);
    if (filesRes.success) setFiles(filesRes.data);
  };

  // Fetch all semesters and courses on mount
  useEffect(() => {
    fetch("/api/semesters")
      .then((r) => r.json())
      .then((json) => { if (json.success) setDbSemesters(json.data); })
      .catch(() => {});
    fetch("/api/courses")
      .then((r) => r.json())
      .then((json) => { if (json.success) setDbCourses(json.data); })
      .catch(() => {});
  }, []);

  // Fetch flat folders list when modals open
  useEffect(() => {
    if (isContributeOpen || isMoveFolderOpen || editingNote) {
      fetchAllFolders();
    }
  }, [isContributeOpen, isMoveFolderOpen, editingNote]);

  // Syllabus sync / migration state
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncSuccess, setSyncSuccess] = useState(false);

  const handleSyncSyllabus = async () => {
    if (!currentUser) {
      alert("Please sign in to sync the syllabus.");
      return;
    }
    setIsSyncing(true);
    try {
      const headers = {
        "Content-Type": "application/json",
        ...(await getAuthHeaders()),
      };
      const semestersToSync = SEMESTERS.map((s) => ({ label: s.label, year: s.year, semNumber: s.number }));

      // 1. Sync semesters (without courses)
      for (const sem of semestersToSync) {
        await fetch("/api/semesters", {
          method: "POST",
          headers,
          body: JSON.stringify({ label: sem.label, year: sem.year, semNumber: sem.semNumber }),
        });
      }

      // 2. Sync courses to the standalone /api/courses endpoint
      for (const sem of semestersToSync) {
        const courses = staticCoursesBySemester[sem.label] || [];
        for (const course of courses) {
          await fetch("/api/courses", {
            method: "POST",
            headers,
            body: JSON.stringify({ ...course, semesterLabel: sem.label }),
          });
        }
      }

      // 3. Re-fetch semesters, courses, and the *current* directory from DB
      //    (scoped like the directory loader, so the open folder stays consistent)
      const [semRes, courseRes, foldersRes, filesRes] = await Promise.all([
        fetch("/api/semesters").then((r) => r.json()),
        fetch("/api/courses").then((r) => r.json()),
        fetchWithAuth(directoryFoldersUrl),
        fetchWithAuth(`/api/files?folderId=${selectedFolderId || "null"}`),
      ]);
      if (semRes.success) setDbSemesters(semRes.data);
      if (courseRes.success) setDbCourses(courseRes.data);
      if (foldersRes.success) setFolders(foldersRes.data);
      if (filesRes.success) setFiles(filesRes.data);

      setSyncSuccess(true);
      setTimeout(() => setSyncSuccess(false), 3000);
    } catch (err) {
      console.error("Failed to sync syllabus data:", err);
    } finally {
      setIsSyncing(false);
    }
  };

  // activeSemesterCourses: prefer DB courses filtered by semesterLabel, fallback to static
  const activeSemesterCourses = useMemo<SemesterCourse[]>(() => {
    if (!selectedSemester) return [];
    const fromDb = dbCourses.filter((c) => c.semesterLabel === selectedSemester);
    return fromDb.length > 0 ? fromDb : (staticCoursesBySemester[selectedSemester] ?? []);
  }, [selectedSemester, dbCourses]);

  // Every course by semester, for the course lists in the dialogs.
  const coursesBySemester = useMemo(
    () =>
      SEMESTERS.map(({ label, number, year }) => {
        const fromDb = dbCourses.filter((c) => c.semesterLabel === label);
        const courses = fromDb.length > 0 ? fromDb : (staticCoursesBySemester[label] ?? []);
        return {
          number,
          courses: courses.map((c) => ({
            ...c,
            year,
            target: courseTarget(c.code, courses.filter((other) => other.code === c.code).length > 1 ? c.title : null),
          })),
        };
      }),
    [dbCourses]
  );

  // Course whose files are shown at /notes/courses/:code. Resolved against the
  // selected semester first, then every known course; the optional ?title=
  // disambiguates electives that share a code (e.g. CSE-4XXX).
  const activeCourseFilter = useMemo<{ code: string; title: string } | null>(() => {
    const code = route.courseCode;
    if (!code) return null;
    const pool = [
      ...activeSemesterCourses,
      ...dbCourses,
      ...Object.values(staticCoursesBySemester).flat(),
    ];
    const sameCode = (c: SemesterCourse) => c.code.toLowerCase() === code.toLowerCase();
    const match =
      pool.find((c) => sameCode(c) && (!courseTitleParam || c.title === courseTitleParam)) ??
      pool.find(sameCode);
    return { code: match?.code ?? code, title: courseTitleParam ?? match?.title ?? code };
  }, [route.courseCode, courseTitleParam, activeSemesterCourses, dbCourses]);

  // Handler: save new semester and its courses to DB
  const handleAddSemester = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addSemLabel || !addSemYear || !addSemNumber) return;
    if (!currentUser) {
      alert("Please sign in to add a semester.");
      return;
    }
    setAddSemLoading(true);
    try {
      const headers = {
        "Content-Type": "application/json",
        ...(await getAuthHeaders()),
      };
      // 1. Save the semester
      const semRes = await fetch("/api/semesters", {
        method: "POST",
        headers,
        body: JSON.stringify({ label: addSemLabel, year: addSemYear, semNumber: addSemNumber }),
      });
      const semJson = await semRes.json();
      if (!semJson.success) throw new Error(semJson.error);

      // 2. Save each course to the standalone /api/courses endpoint
      const validCourses = addSemCourses.filter((c) => c.code && c.title);
      for (const course of validCourses) {
        await fetch("/api/courses", {
          method: "POST",
          headers,
          body: JSON.stringify({ ...course, semesterLabel: addSemLabel }),
        });
      }

      // 3. Update local state: add semester + new courses
      setDbSemesters((prev) => {
        const existing = prev.findIndex((s) => s.label === semJson.data.label);
        if (existing >= 0) { const n = [...prev]; n[existing] = semJson.data; return n; }
        return [...prev, semJson.data];
      });
      setDbCourses((prev) => {
        const others = prev.filter((c) => c.semesterLabel !== addSemLabel);
        return [...others, ...validCourses.map((c) => ({ ...c, semesterLabel: addSemLabel }))];
      });

      setAddSemSuccess(true);
      setTimeout(() => { setAddSemSuccess(false); setIsAddSemesterOpen(false); }, 1500);
    } catch (err) {
      alert(err instanceof Error ? err.message : "Failed to add semester");
    }
    finally { setAddSemLoading(false); }
  };

  // Course of the page being viewed, or of the open folder ("" when there is none)
  const currentCourseTarget = activeCourseFilter
    ? courseTarget(activeCourseFilter.code, courseTitleParam)
    : folderCourse
      ? courseTarget(folderCourse.code, folderCourse.title)
      : "";

  const courseOptionsFor = (semesters: typeof coursesBySemester) => semesters.map(({ number, courses }) => (
    <optgroup key={number} label={`Semester ${number}`}>
      {courses.map((c) => (
        <option key={`${c.code} ${c.title}`} value={c.target}>
          {c.code} {c.title}
        </option>
      ))}
    </optgroup>
  ));
  // A CR works in their own semester only
  const contributeSemesters = me?.role === "cr" ? coursesBySemester.filter((s) => s.number === me.semester) : coursesBySemester;
  const isMyCourse = (target: string) => contributeSemesters.some((s) => s.courses.some((c) => c.target === target));
  const findCourse = (target: string) => coursesBySemester.flatMap((s) => s.courses).find((c) => c.target === target);

  // Folders of the chosen course that this person may add notes to
  const topFolderOf = (folder: DocFolder) => {
    let top = folder;
    for (let depth = 0; top.parentId && depth < 100; depth++) {
      const parent = allFoldersList.find((f) => f.id === top.parentId);
      if (!parent) break;
      top = parent;
    }
    return top;
  };
  const contributeFolders = newFileCourse
    ? allFoldersList.filter((f) => {
        const top = topFolderOf(f);
        return f.canContribute && !!top.courseCode && courseTarget(top.courseCode, top.courseTitle) === newFileCourse;
      })
    : [];

  const chooseFolderCourse = (target: string) => {
    setAddFolderCourse(target);
    const course = findCourse(target);
    if (course) setAddFolderYear(course.year as DocFolder["year"]);
  };

  const openContribute = () => {
    const isAllowed = isMyCourse(currentCourseTarget);
    setNewFileCourse(isAllowed ? currentCourseTarget : "");
    chooseNoteFolder(isAllowed ? selectedFolderId ?? "" : "");
    setIsContributeOpen(true);
  };

  // A note takes the department and year of its folder
  const chooseNoteFolder = (id: string) => {
    setNewFileFolderId(id);
    const folder = [...folders, ...allFoldersList].find((f) => f.id === id);
    if (folder) {
      setNewFileDept(folder.department);
      setNewFileYear(folder.year);
    }
  };

  // The open folder's details arrive with the full list, after the form opens
  useEffect(() => {
    if (isContributeOpen && newFileFolderId) chooseNoteFolder(newFileFolderId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allFoldersList]);

  // Contribute Form submission
  const handleContributeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetFolder = contributeFolders.find((f) => f.id === newFileFolderId);
    if (!newFileTitle || !newFileDriveId || !targetFolder) return;

    const extractedId = driveIdFrom(newFileDriveId);

    const colorMap: Record<string, "blue" | "yellow" | "grey" | "red" | "green"> = {
      CSE: "blue",
      EEE: "red",
      Civil: "grey",
      Mechanical: "green",
    };

    const targetColor = colorMap[newFileDept] || "grey";
    const fileSize = `${(Math.random() * 5 + 1).toFixed(1)} MB`;

    try {
      const headers = {
        "Content-Type": "application/json",
        ...(await getAuthHeaders()),
      };

      const res = await fetch("/api/files", {
        method: "POST",
        headers,
        body: JSON.stringify({
          title: newFileTitle,
          subject: targetFolder.name,
          department: newFileDept,
          year: newFileYear,
          type: newFileType,
          uploadedBy: currentUser
            ? (myName || currentUser.email || "Anonymous Student")
            : (newFileUploader || "Anonymous Student"),
          driveId: extractedId,
          color: targetColor,
          size: fileSize,
          folderId: targetFolder.id,
        }),
      });
      const json = await res.json();
      if (!json.success) throw new Error(json.error);

      await reloadDirectory();

      setIsSubmitSuccess(true);
      setTimeout(() => {
        setIsSubmitSuccess(false);
        setIsContributeOpen(false);
        // Reset form fields
        setNewFileTitle("");
        setNewFileDriveId("");
        // Show the note if it went to another folder than the open one
        if (targetFolder.id !== selectedFolderId) navigate({ view: "files", folderId: targetFolder.id });
      }, 1500);
    } catch (err) {
      alert(err instanceof Error ? err.message : "Failed to add the file");
    }
  };

  // Filter Logic
  const filteredFolders = useMemo(() => {
    return folders.filter((folder) => {
      const matchCourse = selectedCourse === "All" || folder.name === selectedCourse;
      const matchYear = !!courseCodeParam || selectedYear === "All" || folder.year === selectedYear;

      // When inside a subfolder (selectedFolderId is set), show ALL subfolders
      // without course filter — the user is already navigating a specific folder tree
      if (selectedFolderId) return matchCourse && matchYear;

      return matchCourse && matchYear;
    });
  }, [folders, selectedCourse, selectedYear, selectedFolderId, courseCodeParam]);

  const filteredFiles = useMemo(() => {
    let result = files.filter((file) => {
      const matchCourse = selectedCourse === "All" || file.subject === selectedCourse;
      const matchYear = selectedYear === "All" || file.year === selectedYear;
      const matchType = selectedType === "All" || file.type === selectedType;
      const matchSearch =
        file.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
        file.subject.toLowerCase().includes(searchQuery.toLowerCase()) ||
        file.uploadedBy.toLowerCase().includes(searchQuery.toLowerCase());

      // Inside a folder the API already scopes files by folderId, so no extra
      // folder/subject matching here (matching on subject used to hide files
      // that were moved into a folder whose name differs from their subject).
      if (selectedFolderId) return matchCourse && matchYear && matchType && matchSearch;

      // If filtering by a specific course from the Courses tab,
      // match files where subject contains the course title or course code
      const matchActiveCourse = !activeCourseFilter ||
        file.subject.toLowerCase().includes(activeCourseFilter.title.toLowerCase()) ||
        file.subject.toLowerCase().includes(activeCourseFilter.code.toLowerCase()) ||
        file.title.toLowerCase().includes(activeCourseFilter.title.toLowerCase()) ||
        file.title.toLowerCase().includes(activeCourseFilter.code.toLowerCase());

      return matchCourse && matchYear && matchType && matchSearch && matchActiveCourse;
    });

    // Sorting logic
    result = [...result].sort((a, b) => {
      if (sortBy === "type") {
        const typeOrder: Record<string, number> = {
          "Notes": 1,
          "Hand Note": 2,
          "Questions": 3,
          "Others Campus Note": 4
        };
        const orderA = typeOrder[a.type] || 99;
        const orderB = typeOrder[b.type] || 99;
        if (orderA !== orderB) return orderA - orderB;
        return a.title.localeCompare(b.title);
      }
      if (sortBy === "title-asc") {
        return a.title.localeCompare(b.title);
      }
      if (sortBy === "title-desc") {
        return b.title.localeCompare(a.title);
      }
      if (sortBy === "date-oldest") {
        return new Date(a.uploadDate).getTime() - new Date(b.uploadDate).getTime();
      }
      // default: date-newest
      return new Date(b.uploadDate).getTime() - new Date(a.uploadDate).getTime();
    });

    return result;
  }, [files, selectedCourse, selectedYear, selectedType, searchQuery, activeCourseFilter, sortBy, selectedFolderId]);

  const isFolderMissing =
    !locked &&
    !!selectedFolderId &&
    !searchQuery.trim() &&
    !isDirectoryLoading &&
    loadedDirectoryId === directoryKey &&
    breadcrumbs.length === 0;

  const resetFileFilters = () => {
    setSelectedCourse("All");
    setSelectedType("All");
    setSearchQuery("");
  };

  const openCourseFiles = (course: SemesterCourse) => {
    resetFileFilters();
    setSelectedFolder(null);
    setSelectedYear(yearFromSemester(selectedSemester));
    // Electives share placeholder codes (CSE-4XXX); add the title to the URL
    // only when it is needed to tell them apart.
    const isAmbiguous = activeSemesterCourses.filter((c) => c.code === course.code).length > 1;
    navigate({ view: "course", courseCode: course.code, courseTitle: isAmbiguous ? course.title : null });
  };

  /** Browse the whole file repository (root directory, no course filter). */
  const openAllFiles = () => {
    resetFileFilters();
    setSelectedFolder(null);
    navigate({ view: "files" });
  };

  const isLoadingDirectory = isDirectoryLoading && loadedDirectoryId !== directoryKey;
  const hasFilters = selectedYear !== "All" || selectedType !== "All" || sortBy !== "date-newest";

  const openAddFolder = () => {
    // Start from the course on screen, else the year of the selected semester
    if (selectedSemester) setAddFolderYear(yearFromSemester(selectedSemester) as DocFolder["year"]);
    chooseFolderCourse(isMyCourse(currentCourseTarget) ? currentCourseTarget : "");
    setIsAddFolderOpen(true);
  };

  const openAddSemester = () => {
    if (!currentUser) {
      openSignIn();
      return;
    }
    if (selectedSemester) {
      setAddSemLabel(selectedSemester);
      setAddSemYear(yearFromSemester(selectedSemester));
      setAddSemNumber(semesterNumber ?? 1);
    }
    setIsAddSemesterOpen(true);
  };

  /** The previous page; for a page opened from a link, the one above it. */
  const goBack = () => {
    if (canGoBack) {
      router.back();
      return;
    }
    const parent = breadcrumbs.at(-2);
    const above: NotesTarget = selectedFolderId
      ? parent ? { view: "files", folderId: parent.id } : { view: "files" }
      : courseCodeParam ? { view: "courses" } : { view: "dashboard" };
    router.replace(hrefFor(above), { scroll: false });
  };

  const openSignIn = () => {
    setAuthMode("signin");
    setAuthError(null);
    setAuthNotice(null);
    setUnconfirmedEmail(null);
    setIsAuthOpen(true);
  };

  const folderMenu = (folder: DocFolder) => (
    <ActionMenu label={`Actions for ${folder.name}`}>
      <MenuItem onClick={() => void handleShareFolder(folder)}>
        <Share2 /> Copy link
      </MenuItem>
      {folder.canManage && (
        <>
          <MenuItem onClick={() => beginRenameFolder(folder)}>
            <Pencil /> Rename
          </MenuItem>
          <MenuItem
            onClick={() => {
              setMoveFolderId(folder.id);
              setMoveFolderTargetId(folder.parentId || (folder.courseCode ? courseTarget(folder.courseCode, folder.courseTitle) : "root"));
              setIsMoveFolderOpen(true);
            }}
          >
            <FolderInput /> Move
          </MenuItem>
          <MenuItem destructive onClick={() => void handleDeleteFolder(folder)}>
            <Trash2 /> Delete
          </MenuItem>
        </>
      )}
    </ActionMenu>
  );

  const renderFolder = (folder: DocFolder) => (
    <li key={folder.id} className="flex items-center rounded-xl border bg-card pr-1 transition-colors hover:border-ring/40">
      <button
        type="button"
        onClick={() => {
          resetFileFilters();
          openFolder(folder);
        }}
        className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-xl p-3.5 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <Folder className={`size-6 shrink-0 ${colorStyle(folder.color).icon}`} />
        <span className="min-w-0">
          <span className="block truncate font-medium">{folder.name}</span>
          <span className="block truncate text-sm text-muted-foreground">
            {folder.filesCount} {folder.filesCount === 1 ? "file" : "files"}, {folder.department} {folder.year}
          </span>
        </span>
      </button>
      {folderMenu(folder)}
    </li>
  );

  const cardClass =
    "relative flex min-h-45 flex-col justify-between overflow-hidden rounded-2xl border bg-card p-5 shadow-sm transition-shadow hover:shadow-md has-[.card-link:focus-visible]:ring-3 has-[.card-link:focus-visible]:ring-ring/50";

  // The title button covers the whole card; the menu sits above it.
  const cardLinkClass = "card-link line-clamp-2 cursor-pointer text-left outline-none after:absolute after:inset-0";

  const renderFolderCard = (folder: DocFolder) => (
    <li key={folder.id} className={cardClass}>
      <span aria-hidden="true" className={`absolute inset-x-0 top-0 h-1.5 ${colorStyle(folder.color).bar}`} />
      <div>
        <div className="flex items-center justify-between gap-2">
          <span className={`truncate rounded-full px-2.5 py-0.5 text-xs font-medium ${colorStyle(folder.color).badge}`}>
            {folder.department}, {folder.year}
          </span>
          <span className="relative z-10 -mr-3">{folderMenu(folder)}</span>
        </div>
        <h3 className="mt-1 font-serif leading-snug text-primary">
          <button
            type="button"
            className={cardLinkClass}
            onClick={() => {
              resetFileFilters();
              openFolder(folder);
            }}
          >
            {folder.name}
          </button>
        </h3>
        <p className="mt-1 text-sm text-muted-foreground">
          {folder.filesCount} {folder.filesCount === 1 ? "file" : "files"}
        </p>
      </div>
      <div aria-hidden="true" className="mt-3 flex items-center justify-between border-t pt-3 text-sm font-medium text-accent-strong">
        <span className="flex items-center gap-2">
          <Folder className="size-4" /> Open folder
        </span>
        <ChevronRight className="size-4 text-muted-foreground" />
      </div>
    </li>
  );

  const renderFileCard = (file: DocFile) => (
    <li key={file.id} className={cardClass}>
      <span aria-hidden="true" className={`absolute inset-x-0 top-0 h-1.5 ${colorStyle(file.color).bar}`} />
      <div>
        <div className="flex min-h-10 items-center justify-between gap-2">
          <span className={`truncate rounded-full px-2.5 py-0.5 text-xs font-medium ${colorStyle(file.color).badge}`}>
            {file.department}, {TYPE_LABELS[file.type]}
          </span>
          {(file.canManage || file.canReport) && (
            <span className="relative z-10 -mr-3">
              <ActionMenu label={`Actions for ${file.title}`}>
                {file.canManage && (
                  <>
                    <MenuItem onClick={() => setEditingNote(file)}>
                      <Pencil /> Edit
                    </MenuItem>
                    <MenuItem onClick={() => setHistoryNote(file)}>
                      <History /> History
                    </MenuItem>
                  </>
                )}
                {file.canReport && (
                  <MenuItem onClick={() => setReportingNote(file)}>
                    <Flag /> Report a problem
                  </MenuItem>
                )}
                {file.canDelete && (
                  <MenuItem destructive onClick={() => void handleDeleteFile(file)}>
                    <Trash2 /> Delete
                  </MenuItem>
                )}
              </ActionMenu>
            </span>
          )}
        </div>
        <h3 className="mt-1 font-serif leading-snug text-primary">
          <button type="button" className={cardLinkClass} onClick={() => setPreviewFile(file)}>
            {file.title}
          </button>
        </h3>
        <p className="mt-1 truncate text-sm text-muted-foreground">Subject: {file.subject}</p>
      </div>
      <div className="mt-3 flex items-center justify-between gap-3 border-t pt-3 text-sm">
        <span className="min-w-0">
          <span className="block text-xs text-muted-foreground">Uploaded by</span>
          <span className="block truncate font-medium">{file.uploadedBy}</span>
        </span>
        <span aria-hidden="true" className="shrink-0 rounded-lg bg-secondary px-3 py-2 font-medium text-secondary-foreground">View file</span>
      </div>
    </li>
  );

  const renderCourses = () => (
    <ul className="divide-y overflow-hidden rounded-xl border bg-card">
      {activeSemesterCourses.map((course) => (
        <li key={`${course.code} ${course.title}`}>
          <button
            type="button"
            onClick={() => openCourseFiles(course)}
            className="grid w-full cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-0.5 px-4 py-3.5 text-left transition-colors outline-none hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset sm:grid-cols-[6.5rem_minmax(0,1fr)_5.5rem_auto]"
          >
            <span className="col-start-1 row-start-2 text-sm text-muted-foreground tabular-nums sm:row-start-1">
              {course.code}
              <span className="sm:hidden">, {course.creditHours} credits</span>
            </span>
            <span className="col-start-1 row-start-1 min-w-0 sm:col-start-2">
              <span className="block font-medium">{course.title}</span>
              {course.instructor && <span className="block text-sm text-muted-foreground">{course.instructor}</span>}
            </span>
            <span className="hidden text-right text-sm text-muted-foreground tabular-nums sm:block">{course.creditHours} credits</span>
            <ChevronRight className="col-start-2 row-span-2 row-start-1 size-4 text-muted-foreground sm:col-start-4 sm:row-span-1" />
          </button>
        </li>
      ))}
    </ul>
  );

  const crumbClass = "cursor-pointer rounded py-2 underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50";

  return (
    <div className="flex h-dvh overflow-hidden bg-background text-foreground">
      {/* --- Sidebar (large screens) --- */}
      <aside
        className={`hidden shrink-0 flex-col justify-between bg-deep py-5 text-deep-foreground lg:flex ${
          isSidebarCollapsed ? "w-20 px-3" : "w-60 px-4"
        }`}
      >
        <div className="flex flex-col gap-7">
          <div className={`flex items-center gap-2 ${isSidebarCollapsed ? "flex-col" : "justify-between"}`}>
            <Link
              href={hrefFor({ view: "dashboard" })}
              className="flex items-center gap-3 rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-accent"
            >
              <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-accent font-serif text-lg text-accent-foreground">N</span>
              <span className={isSidebarCollapsed ? "sr-only" : "font-serif text-xl"}>NoteKhata</span>
            </Link>
            <button
              type="button"
              onClick={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
              aria-label={isSidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              className="flex size-9 cursor-pointer items-center justify-center rounded-lg text-deep-muted outline-none hover:bg-white/10 hover:text-white focus-visible:ring-3 focus-visible:ring-accent"
            >
              <ChevronLeft className={`size-4 ${isSidebarCollapsed ? "rotate-180" : ""}`} />
            </button>
          </div>

          <nav aria-label="NoteKhata" className="flex flex-col gap-1">
            {[...NAV_ITEMS, ...(currentUser ? [REPORTS_ITEM, PROFILE_ITEM] : []), ...(seesUsers ? [{ ...USERS_ITEM, label: isAdmin ? "Users" : "Students" }] : [])].map(({ id, label, icon: Icon }) => {
              const isActive = route.section === id;
              const count = id === "reports" ? waitingReports : 0;
              return (
                <Link
                  key={id}
                  href={hrefFor({ view: id })}
                  scroll={false}
                  aria-current={isActive ? "page" : undefined}
                  title={isSidebarCollapsed ? label : undefined}
                  className={`relative flex h-11 items-center gap-3 rounded-lg text-sm font-medium outline-none transition-colors focus-visible:ring-3 focus-visible:ring-accent ${
                    isSidebarCollapsed ? "justify-center" : "px-3"
                  } ${isActive ? "bg-white/12 text-white" : "text-deep-muted hover:bg-white/6 hover:text-white"}`}
                >
                  <Icon className={`size-5 shrink-0 ${isActive ? "text-accent" : ""}`} />
                  <span className={isSidebarCollapsed ? "sr-only" : ""}>{label}</span>
                  {count > 0 && (
                    <span className={`rounded-full bg-accent px-2 py-0.5 text-xs font-medium text-accent-foreground tabular-nums ${isSidebarCollapsed ? "absolute top-0 right-0" : "ml-auto"}`}>
                      {count}<span className="sr-only"> to check</span>
                    </span>
                  )}
                </Link>
              );
            })}
          </nav>
        </div>

        <Link
          href="/"
          title={isSidebarCollapsed ? "College website" : undefined}
          className={`flex h-11 items-center gap-3 rounded-lg text-sm font-medium text-deep-muted outline-none transition-colors hover:bg-white/6 hover:text-white focus-visible:ring-3 focus-visible:ring-accent ${
            isSidebarCollapsed ? "justify-center" : "px-3"
          }`}
        >
          <GraduationCap className="size-5 shrink-0" />
          <span className={isSidebarCollapsed ? "sr-only" : ""}>College website</span>
        </Link>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* --- Top bar --- */}
        <header className="flex h-16 shrink-0 items-center justify-between gap-3 border-b bg-card px-4 md:px-8">
          {/* Phones have room for one of the two: the logo on the dashboard, Back elsewhere */}
          {(canGoBack || activeTab !== "dashboard") && (
            <Button
              variant="outline"
              size="icon"
              aria-label="Back"
              title="Back"
              className={`size-10 shrink-0 ${activeTab === "dashboard" ? "hidden lg:inline-flex" : ""}`}
              onClick={goBack}
            >
              <ArrowLeft />
            </Button>
          )}
          <Link
            href="/"
            aria-label="College website"
            className={`size-10 shrink-0 items-center justify-center rounded-lg bg-deep font-serif text-lg text-accent outline-none focus-visible:ring-3 focus-visible:ring-ring/50 lg:hidden ${activeTab === "dashboard" ? "flex" : "hidden"}`}
          >
            N
          </Link>
          <form
            role="search"
            className="relative mr-auto w-full max-w-md"
            onSubmit={(event) => {
              event.preventDefault();
              // Results are listed in the file browser.
              if (searchQuery.trim() && activeTab !== "files") navigate({ view: "files" });
            }}
          >
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              enterKeyHint="search"
              aria-label="Search notes and folders"
              placeholder="Search notes and folders"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9"
            />
          </form>

          {isAuthLoading ? (
            <span className="flex size-10 items-center justify-center" role="status" aria-label="Checking sign-in">
              <Loader2 className="size-4 animate-spin text-muted-foreground" />
            </span>
          ) : currentUser ? (
            <div className="flex shrink-0 items-center gap-2">
              {me && (
                <NotificationBell
                  key={me.id}
                  onOpen={openNotice}
                  onNew={() => { if (me.role !== "student") void loadWaitingReports(); }}
                />
              )}
              <Button variant="ghost" aria-label="Your profile" title={currentUser.email ?? undefined} onClick={() => navigate({ view: "profile" })}>
                <UserRound />
                <span className="hidden max-w-48 truncate md:inline">
                  {myName || currentUser.email?.split("@")[0] || "Student"}
                </span>
              </Button>
              {/* On phones this is on the profile page */}
              <Button variant="outline" className="hidden sm:inline-flex" onClick={handleSignOut}>
                <LogOut /> Sign out
              </Button>
            </div>
          ) : (
            <Button onClick={openSignIn}>Sign in</Button>
          )}
        </header>

        {/* --- Content --- */}
        <main ref={contentRef} data-notes-view={activeTab} className="flex-1 overflow-y-auto px-4 py-6 md:px-8 md:py-8">
          {children}

          {/* ================= DASHBOARD ================= */}
          {activeTab === "dashboard" && (
            <div className="mx-auto flex max-w-7xl flex-col gap-8">
              <h1 className="sr-only">Dashboard</h1>

              <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12 xl:gap-8">
                {/* Semester */}
                <section aria-labelledby="semester-title" className="flex flex-col gap-4 rounded-3xl border bg-card p-5 shadow-sm lg:col-span-6 xl:col-span-4 xl:p-6">
                  <div className="flex items-center justify-between gap-3 border-b pb-3">
                    <div>
                      <h2 id="semester-title" className="font-serif text-primary">Semester</h2>
                      <p className="text-sm text-muted-foreground">Select your current semester</p>
                    </div>
                    {isAdmin && (
                      <Button variant="accent" size="sm" onClick={openAddSemester}>
                        <Plus /> Add
                      </Button>
                    )}
                  </div>

                  {[...new Set(SEMESTERS.map((s) => s.year))].map((year) => (
                    <div key={year} role="group" aria-label={year} className="flex flex-col gap-2">
                      <span className="w-fit rounded-full bg-secondary px-2.5 py-0.5 text-xs font-medium text-secondary-foreground">{year}</span>
                      <div className="grid grid-cols-2 gap-2">
                        {SEMESTERS.filter((s) => s.year === year).map(({ label, number }) => {
                          const isActive = selectedSemester === label;
                          return (
                            <button
                              key={label}
                              type="button"
                              aria-pressed={isActive}
                              onClick={() => setSelectedSemester(isActive ? null : label)}
                              className={`cursor-pointer rounded-xl border px-3 py-2.5 text-left text-sm font-medium outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 ${
                                isActive ? "border-ring bg-secondary text-secondary-foreground ring-2 ring-ring/30" : "hover:border-ring/50 hover:bg-muted"
                              }`}
                            >
                              <span className="block text-xs text-muted-foreground">Sem {number}</span>
                              {label.replace(`${year} `, "")}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}

                  {selectedSemester && (
                    <div className="rounded-xl border border-accent/40 bg-accent/10 p-3">
                      <p className="text-xs text-accent-strong">Active semester</p>
                      <p className="text-sm font-medium">{semesterTitle(selectedSemester)}</p>
                      <div className="mt-2 flex gap-2">
                        <Button variant="outline" size="sm" onClick={() => navigate({ view: "courses" })}>Courses</Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setSelectedYear(yearFromSemester(selectedSemester));
                            navigate({ view: "files" });
                          }}
                        >
                          Files
                        </Button>
                      </div>
                    </div>
                  )}
                </section>

                {/* Courses of the selected semester */}
                <section aria-labelledby="courses-title" className="flex flex-col gap-4 rounded-3xl border bg-card p-5 shadow-sm lg:col-span-6 xl:col-span-5 xl:p-6">
                  <div className="flex items-center justify-between gap-3 border-b pb-3">
                    <div>
                      <h2 id="courses-title" className="font-serif text-primary">Courses</h2>
                      <p className="text-sm text-muted-foreground">{semesterTitle(selectedSemester) ?? "Select a semester to view courses"}</p>
                    </div>
                    <Button variant="ghost" size="sm" className="text-accent-strong" onClick={() => navigate({ view: "courses" })}>
                      Full view
                    </Button>
                  </div>
                  {activeSemesterCourses.length === 0 ? (
                    <div className="flex flex-col items-center gap-3 py-8 text-center text-sm text-muted-foreground">
                      <GraduationCap className="size-8 text-accent" />
                      {selectedSemester ? "No courses added yet." : "Pick a semester to see its courses"}
                    </div>
                  ) : (
                    <ul className="flex max-h-[29rem] flex-col gap-2.5 overflow-y-auto p-1">
                      {activeSemesterCourses.map((course) => (
                        <li key={`${course.code} ${course.title}`}>
                          <button
                            type="button"
                            onClick={() => openCourseFiles(course)}
                            className="flex w-full cursor-pointer items-center gap-3 rounded-2xl border bg-muted/50 p-3 text-left outline-none transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
                          >
                            <span className="flex h-9 w-11 shrink-0 items-center justify-center rounded-xl bg-deep text-xs font-medium text-white">
                              {course.code.split("-")[0]}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block text-sm leading-snug font-medium">{course.title}</span>
                              <span className="block text-xs text-muted-foreground tabular-nums">{course.code}</span>
                            </span>
                            <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{course.creditHours} cr</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                {/* Recently added */}
                <section aria-labelledby="recent-title" className="flex flex-col gap-5 rounded-3xl border bg-card p-5 shadow-sm lg:col-span-12 xl:col-span-3 xl:p-6">
                  <div className="flex items-center justify-between gap-2 border-b pb-3">
                    <h2 id="recent-title" className="font-serif text-primary">Recently Added</h2>
                    <Button variant="ghost" size="sm" className="-mr-2 px-2 text-accent-strong" onClick={openAllFiles}>
                      All files
                    </Button>
                  </div>
                  {isLoadingDirectory ? (
                    <ListSkeleton rows={3} />
                  ) : locked ? (
                    <div className="flex flex-col items-start gap-3 text-sm text-muted-foreground">
                      {locked === "sign-in" ? "Sign in to see notes." : "Choose your semester to see notes."}
                      <Button variant="outline" size="sm" onClick={() => (locked === "sign-in" ? openSignIn() : setIsSemesterAskOpen(true))}>
                        {locked === "sign-in" ? "Sign in" : "Choose semester"}
                      </Button>
                    </div>
                  ) : (
                    <>
                      <div>
                        <h3 className="mb-1 text-sm font-medium text-muted-foreground">Recent files</h3>
                        {files.length === 0 && <p className="py-2 text-sm text-muted-foreground">No files yet.</p>}
                        <ul>
                          {files.slice(0, 3).map((file) => (
                            <li key={file.id}>
                              <button
                                type="button"
                                onClick={() => setPreviewFile(file)}
                                className="flex w-full cursor-pointer items-center gap-3 rounded-xl p-2 text-left outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
                              >
                                <FileText className="size-5 shrink-0 text-blue-600 dark:text-blue-400" />
                                <span className="min-w-0">
                                  <span className="block truncate text-sm font-medium">{file.title}</span>
                                  <span className="block truncate text-xs text-muted-foreground">Uploaded by {file.uploadedBy}</span>
                                </span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      </div>
                      <div>
                        <h3 className="mb-2 text-sm font-medium text-muted-foreground">Recent folders</h3>
                        {folders.length === 0 && <p className="text-sm text-muted-foreground">No folders yet.</p>}
                        <ul className="flex flex-col gap-2">{folders.slice(0, 3).map(renderFolder)}</ul>
                      </div>
                    </>
                  )}
                </section>
              </div>
            </div>
          )}

          {/* ================= FILES ================= */}
          {activeTab === "files" && (
            <div className="mx-auto flex max-w-6xl flex-col gap-6">
              <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
                <div className="min-w-0">
                  {(selectedFolderId || activeCourseFilter) && (
                    <nav aria-label="Breadcrumb" className="mb-1 flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
                      <button
                        type="button"
                        className={crumbClass}
                        onClick={activeCourseFilter || folderCourse ? () => navigate({ view: "courses" }) : clearFolderSelection}
                      >
                        {activeCourseFilter || folderCourse ? "Courses" : "All files"}
                      </button>
                      {!activeCourseFilter && folderCourse && (
                        <span className="flex items-center gap-1.5">
                          <ChevronRight className="size-3.5" />
                          <button
                            type="button"
                            className={crumbClass}
                            onClick={() => navigate({ view: "course", courseCode: folderCourse.code, courseTitle: folderCourse.title })}
                          >
                            {folderCourse.title ?? folderCourse.code}
                          </button>
                        </span>
                      )}
                      {breadcrumbs.slice(0, -1).map((crumb) => (
                        <span key={crumb.id} className="flex items-center gap-1.5">
                          <ChevronRight className="size-3.5" />
                          <button type="button" className={crumbClass} onClick={() => openFolder(crumb)}>
                            {crumb.name}
                          </button>
                        </span>
                      ))}
                    </nav>
                  )}
                  <h1 className="font-serif text-2xl break-words md:text-3xl">
                    {activeCourseFilter
                      ? activeCourseFilter.title
                      : searchQuery.trim()
                      ? `Results for “${searchQuery.trim()}”`
                      : selectedFolderId
                      ? selectedFolder ?? (locked ? "Folder" : isFolderMissing ? "Folder not found" : "Loading folder…")
                      : "All files"}
                  </h1>
                  {activeCourseFilter && <p className="mt-1 text-muted-foreground tabular-nums">{activeCourseFilter.code}</p>}
                </div>

                <div className="flex shrink-0 flex-wrap gap-2">
                  {canManageFolders && (
                    <Button variant="outline" onClick={openAddFolder}>
                      <FolderPlus /> New folder
                    </Button>
                  )}
                  {canUpload && (
                    <Button variant="accent" onClick={openContribute}>
                      <Plus /> Contribute notes
                    </Button>
                  )}
                </div>
              </div>

              {locked && !isLoadingDirectory ? (
                <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-input px-4 py-12 text-center">
                  <Lock className="size-6 text-muted-foreground" />
                  {locked === "sign-in" ? (
                    <>
                      <p className="font-medium">Sign in to see notes.</p>
                      <Button variant="accent" className="mt-2" onClick={openSignIn}>Sign in</Button>
                    </>
                  ) : locked === "choose-semester" ? (
                    <>
                      <p className="font-medium">Choose your semester to see notes.</p>
                      <Button variant="accent" className="mt-2" onClick={() => setIsSemesterAskOpen(true)}>Choose semester</Button>
                    </>
                  ) : (
                    <>
                      <p className="font-medium">This is not open to you yet.</p>
                      <p className="max-w-md text-muted-foreground">
                        You can open notes for semester {me?.semester} and earlier. If your semester is wrong, ask an admin to change it.
                      </p>
                    </>
                  )}
                </div>
              ) : isFolderMissing ? (
                <div className="rounded-xl border border-dashed border-input px-4 py-12 text-center">
                  <p className="font-medium">This folder was deleted or the link is wrong.</p>
                  <Button variant="outline" className="mt-4" onClick={clearFolderSelection}>
                    Go to all files
                  </Button>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-2 items-end gap-3 sm:flex">
                    <label className="flex min-w-0 flex-col gap-1.5 sm:w-52">
                      <span className="field-label">Type</span>
                      <select value={selectedType} onChange={(e) => setSelectedType(e.target.value)} className="field-select">
                        <option value="All">All types</option>
                        {Object.entries(TYPE_LABELS).map(([value, label]) => (
                          <option key={value} value={value}>{label}</option>
                        ))}
                      </select>
                    </label>
                    <label className="flex min-w-0 flex-col gap-1.5 sm:w-52">
                      <span className="field-label">Sort by</span>
                      <select value={sortBy} onChange={(e) => setSortBy(e.target.value)} className="field-select">
                        <option value="date-newest">Newest first</option>
                        <option value="date-oldest">Oldest first</option>
                        <option value="type">Type</option>
                        <option value="title-asc">Title A to Z</option>
                        <option value="title-desc">Title Z to A</option>
                      </select>
                    </label>
                    {hasFilters && (
                      <Button
                        variant="ghost"
                        className="col-span-2 justify-self-start"
                        onClick={() => {
                          setSelectedCourse("All");
                          setSelectedYear("All");
                          setSelectedType("All");
                          setSortBy("date-newest");
                        }}
                      >
                        <X /> Clear filters
                      </Button>
                    )}
                    {selectedYear !== "All" && (
                      <p className="col-span-2 text-sm text-muted-foreground sm:ml-auto sm:self-center">Showing {selectedYear} only</p>
                    )}
                  </div>

                  {isLoadingDirectory ? (
                    <ListSkeleton rows={6} />
                  ) : (
                    <>
                      {filteredFolders.length > 0 && (
                        <section aria-labelledby="folder-list-title">
                          <h2 id="folder-list-title" className="mb-3 text-lg font-semibold">Folders</h2>
                          <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">{filteredFolders.map(renderFolderCard)}</ul>
                        </section>
                      )}

                      <section aria-labelledby="file-list-title">
                        <h2 id="file-list-title" className="mb-3 text-lg font-semibold">
                          Files <span className="font-normal text-muted-foreground tabular-nums">{filteredFiles.length}</span>
                        </h2>
                        {filteredFiles.length > 0 ? (
                          <ul className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">{filteredFiles.map(renderFileCard)}</ul>
                        ) : (
                          <div className="rounded-xl border border-dashed border-input px-4 py-12 text-center">
                            <p className="font-medium">
                              {searchQuery.trim() || hasFilters ? "No files match." : "No files here yet."}
                            </p>
                            <p className="mt-1 text-muted-foreground">
                              {searchQuery.trim() || hasFilters
                                ? "Try another word or clear the filters."
                                : filteredFolders.length > 0
                                ? "Open a folder above."
                                : canUpload
                                ? "Have notes for this? Add the first file."
                                : "Your CR or teacher will add them."}
                            </p>
                          </div>
                        )}
                      </section>
                    </>
                  )}
                </>
              )}
            </div>
          )}

          {/* ================= CALENDAR ================= */}
          {activeTab === "calendar" && (
            <div className="mx-auto max-w-3xl">
              <h1 className="font-serif text-2xl md:text-3xl">Schedules and timetable</h1>
              <p className="mt-1.5 mb-6 text-muted-foreground">Upcoming submissions, March 2021</p>
              <ul className="divide-y overflow-hidden rounded-xl border bg-card">
                {CALENDAR_EVENTS.map((event) => (
                  <li key={event.title} className="flex items-center gap-4 px-4 py-4">
                    <span className="w-12 shrink-0 text-center">
                      <span className="block text-2xl leading-none font-semibold tabular-nums">{event.day}</span>
                      <span className="text-sm text-muted-foreground">March</span>
                    </span>
                    <span className="min-w-0">
                      <span className="block font-medium">{event.title}</span>
                      <span className="block text-sm text-muted-foreground">{event.course}. {event.detail}</span>
                    </span>
                  </li>
                ))}
              </ul>
              <div className="mt-8 flex flex-col items-start justify-between gap-4 rounded-xl bg-deep p-5 text-deep-foreground sm:flex-row sm:items-center">
                <div>
                  <h2 className="text-lg font-semibold">Preparing for an exam?</h2>
                  <p className="mt-1 text-deep-muted">Find class notes and past question papers in Files.</p>
                </div>
                <Button variant="accent" onClick={openAllFiles}>Browse files</Button>
              </div>
            </div>
          )}

          {/* ================= COURSES ================= */}
          {activeTab === "courses" && (
            <div className="mx-auto flex max-w-4xl flex-col gap-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <h1 className="font-serif text-2xl md:text-3xl">Courses</h1>
                  <p className="mt-1.5 text-muted-foreground">Open a course to see its notes and question papers.</p>
                </div>
                {isAdmin && (
                  <Button variant="outline" onClick={openAddSemester}>
                    <Plus /> Add semester
                  </Button>
                )}
              </div>

              {/* Only when the database has no syllabus yet */}
              {dbSemesters.length === 0 && isAdmin && (
                <div className="flex flex-col items-start justify-between gap-4 rounded-xl border border-accent bg-accent/10 p-4 sm:flex-row sm:items-center">
                  <div>
                    <p className="font-medium">The course list isn&apos;t saved yet</p>
                    <p className="text-sm text-muted-foreground">Save the built-in B.Sc. in CSE syllabus to the database.</p>
                  </div>
                  <Button onClick={handleSyncSyllabus} disabled={isSyncing}>
                    {isSyncing && <Loader2 className="animate-spin" />}
                    {isSyncing ? "Saving…" : syncSuccess ? "Saved" : "Save syllabus"}
                  </Button>
                </div>
              )}

              <div role="group" aria-label="Semester" className="grid grid-cols-4 gap-2 sm:grid-cols-8">
                {SEMESTERS.map(({ label, number, title }) => {
                  const isActive = selectedSemester === label;
                  return (
                    <button
                      key={label}
                      type="button"
                      aria-pressed={isActive}
                      aria-label={`Sem ${number}, ${title}`}
                      onClick={() => setSelectedSemester(isActive ? null : label)}
                      className={`h-11 cursor-pointer rounded-lg border text-sm font-medium outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 ${
                        isActive ? "border-accent bg-accent text-accent-foreground" : "border-input bg-card hover:bg-muted"
                      }`}
                    >
                      Sem {number}
                    </button>
                  );
                })}
              </div>

              {activeSemesterCourses.length > 0 ? (
                renderCourses()
              ) : (
                <p className="rounded-xl border border-dashed border-input px-4 py-12 text-center text-muted-foreground">
                  {selectedSemester ? "No courses added for this semester yet." : "Choose a semester to see its courses."}
                </p>
              )}
            </div>
          )}

          {/* ================= USERS ================= */}
          {activeTab === "users" &&
            (me && seesUsers ? (
              <UsersPage me={me} />
            ) : (
              <p className="mx-auto max-w-2xl rounded-xl border border-dashed border-input px-4 py-12 text-center text-muted-foreground">
                {isAuthLoading || (currentUser && !me) ? "Loading…" : "Only admins can open this page."}
              </p>
            ))}

          {/* ================= REPORTS ================= */}
          {activeTab === "reports" &&
            (me ? (
              <ReportsPage
                key={`${me.id} ${me.role} ${reportsVisit}`}
                me={me}
                showMine={searchParams.get("tab") === "mine"}
                onOpenFolder={(id) => { resetFileFilters(); navigate({ view: "files", folderId: id }); }}
                onChanged={() => void loadWaitingReports()}
              />
            ) : (
              <div className="mx-auto flex max-w-2xl flex-col items-center gap-3 rounded-xl border border-dashed border-input px-4 py-12 text-center text-muted-foreground">
                {isAuthLoading || currentUser ? "Loading…" : (
                  <>
                    <p>Sign in to see your reports.</p>
                    <Button variant="accent" onClick={openSignIn}>Sign in</Button>
                  </>
                )}
              </div>
            ))}

          {/* ================= PROFILE ================= */}
          {activeTab === "profile" &&
            (me ? (
              <ProfilePage
                me={me}
                onSave={loadMe}
                onChooseSemester={() => setIsSemesterAskOpen(true)}
                onManageUsers={() => navigate({ view: "users" })}
                waitingReports={waitingReports}
                onShowReports={() => navigate({ view: "reports" })}
                onSignOut={() => void handleSignOut()}
              />
            ) : (
              <div className="mx-auto flex max-w-2xl flex-col items-center gap-3 rounded-xl border border-dashed border-input px-4 py-12 text-center text-muted-foreground">
                {isAuthLoading || currentUser ? "Loading…" : (
                  <>
                    <p>Sign in to see your profile.</p>
                    <Button variant="accent" onClick={openSignIn}>Sign in</Button>
                  </>
                )}
              </div>
            ))}

          {/* ================= SETTINGS ================= */}
          {activeTab === "settings" && (
            <div className="mx-auto max-w-2xl">
              <h1 className="mb-6 font-serif text-2xl md:text-3xl">Settings</h1>
              <div className="flex items-center justify-between gap-4 rounded-xl border bg-card p-4">
                <div>
                  <p id="theme-label" className="font-medium">Dark mode</p>
                  <p className="text-sm text-muted-foreground">Remembered on this device.</p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={isDark}
                  aria-labelledby="theme-label"
                  onClick={toggleDark}
                  className={`flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full p-1 outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 ${
                    isDark ? "bg-accent" : "bg-muted-foreground"
                  }`}
                >
                  <span className={`size-5 rounded-full bg-white transition-transform duration-150 ${isDark ? "translate-x-5" : ""}`} />
                </button>
              </div>
            </div>
          )}
        </main>

        {/* --- Bottom navigation (phones and tablets) --- */}
        <nav aria-label="NoteKhata" className="grid shrink-0 grid-cols-5 border-t bg-card pb-[env(safe-area-inset-bottom)] lg:hidden">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const isActive = route.section === id;
            return (
              <Link
                key={id}
                href={hrefFor({ view: id })}
                scroll={false}
                aria-current={isActive ? "page" : undefined}
                className={`flex h-15 flex-col items-center justify-center gap-1 text-xs font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset ${
                  isActive ? "text-accent-strong" : "text-muted-foreground"
                }`}
              >
                <Icon className="size-5" />
                {label}
              </Link>
            );
          })}
        </nav>
      </div>

      {/* ================= DIALOG: FILE DETAILS ================= */}
      <Dialog open={!!previewFile} onOpenChange={(open) => !open && setPreviewFile(null)}>
        {previewFile && (
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{previewFile.title}</DialogTitle>
              <DialogDescription>{previewFile.subject}</DialogDescription>
            </DialogHeader>
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-2 text-sm">
              <dt className="text-muted-foreground">Type</dt>
              <dd>{TYPE_LABELS[previewFile.type]}</dd>
              <dt className="text-muted-foreground">For</dt>
              <dd>{previewFile.department}, {previewFile.year}</dd>
              <dt className="text-muted-foreground">Uploaded by</dt>
              <dd className="break-words">{previewFile.uploadedBy}</dd>
              <dt className="text-muted-foreground">Date</dt>
              <dd>{formatDate(previewFile.uploadDate)}</dd>
              <dt className="text-muted-foreground">Size</dt>
              <dd>{previewFile.size || "Unknown"}</dd>
            </dl>
            <DialogFooter>
              {previewFile.canReport ? (
                <Button variant="outline" onClick={() => { setReportingNote(previewFile); setPreviewFile(null); }}>
                  <Flag /> Report a problem
                </Button>
              ) : (
                <Button variant="outline" onClick={() => setPreviewFile(null)}>Close</Button>
              )}
              <a
                href={`https://drive.google.com/file/d/${previewFile.driveId}/view`}
                target="_blank"
                rel="noopener noreferrer"
                className={buttonVariants({ variant: "accent" })}
              >
                <ExternalLink /> Open in Google Drive
              </a>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>

      {/* ================= MODAL: AUTH (Sign In / Sign Up) ================= */}
      <Dialog open={isAuthOpen} onOpenChange={setIsAuthOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {unconfirmedEmail ? "Enter the code" : authMode === "signin" ? "Sign in" : "Create an account"}
            </DialogTitle>
            <DialogDescription>
              {unconfirmedEmail
                ? `We sent a code to ${unconfirmedEmail}. No email? Check spam. If you already had an account, go back and sign in.`
                : authMode === "signin"
                ? "Use your NoteKhata email and password."
                : "Register with your email address."}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={unconfirmedEmail ? handleConfirm : handleAuth} className="flex flex-col gap-4">
            {authError && (
              <div role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
                {authError}
              </div>
            )}
            {authNotice && <p role="status" className="rounded-lg bg-muted p-3 text-sm">{authNotice}</p>}
            {unconfirmedEmail && (
              <>
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="auth-code" className="field-label">Code from the email</label>
                  <Input id="auth-code"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    autoFocus
                    required
                    pattern="[0-9]{6,10}"
                    title="The numbers from the email"
                    maxLength={10}
                    value={authCode}
                    onChange={(e) => setAuthCode(e.target.value.replace(/\D/g, ""))}
                  />
                </div>
                <Button type="button" variant="outline" size="sm" className="self-start" onClick={() => void handleResend()}>
                  Send a new code
                </Button>
              </>
            )}

            {!unconfirmedEmail && authMode === "signup" && (
              <div className="flex flex-col gap-1.5">
                <label htmlFor="field-1" className="field-label">Full Name</label>
                <Input id="field-1"
                  type="text"
                  required
                  placeholder="Your full name"
                  value={authName}
                  onChange={(e) => setAuthName(e.target.value)}
                />
              </div>
            )}

            {!unconfirmedEmail && <>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="field-2" className="field-label">Email Address</label>
              <Input id="field-2"
                type="email"
                required
                placeholder="you@example.com"
                value={authEmail}
                onChange={(e) => setAuthEmail(e.target.value)}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="field-3" className="field-label">Password</label>
              <Input id="field-3"
                type="password"
                required
                placeholder="••••••••"
                value={authPassword}
                onChange={(e) => setAuthPassword(e.target.value)}
              />
            </div>
            </>}

            <DialogFooter>
              <button
                type="button"
                onClick={() => {
                  if (!unconfirmedEmail) setAuthMode(authMode === "signin" ? "signup" : "signin");
                  setAuthError(null);
                  setAuthNotice(null);
                  setUnconfirmedEmail(null);
                }}
                className="flex min-h-10 cursor-pointer items-center gap-1 rounded-lg text-sm font-medium text-accent-strong underline-offset-4 hover:underline"
              >
                {unconfirmedEmail
                  ? "Back to sign in"
                  : authMode === "signin"
                  ? "No account? Create one"
                  : "Have an account? Sign in"}
              </button>

              <Button
                type="submit"
                variant="accent"
                disabled={isCheckingCode}
              >
                {unconfirmedEmail ? "Confirm" : authMode === "signin" ? "Sign in" : "Create account"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* ================= MODAL: CONTRIBUTE RESOURCE FORM ================= */}
      <Dialog open={isContributeOpen} onOpenChange={setIsContributeOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              Contribute notes
            </DialogTitle>
            <DialogDescription>
              Share Google Drive links to study materials or previous question sheets with other students.
            </DialogDescription>
          </DialogHeader>

          {isSubmitSuccess ? (
            <div className="flex flex-col items-center justify-center p-8 text-center gap-4">
              <div className="w-12 h-12 bg-accent/20 text-accent-strong rounded-full flex items-center justify-center">
                <Check className="w-6 h-6" />
              </div>
              <h4 className="text-sm font-medium">Thank you for sharing!</h4>
              <p className="text-sm text-muted-foreground">
                Your file is now in NoteKhata.
              </p>
            </div>
          ) : (
            <form onSubmit={handleContributeSubmit} className="flex flex-col gap-4">
              {/* Field: Title */}
              <div className="flex flex-col gap-1.5">
                <label htmlFor="field-4" className="field-label">Document Title</label>
                <Input id="field-4"
                  required
                  placeholder="e.g. Data Structures — Lecture Notes, Week 5"
                  value={newFileTitle}
                  onChange={(e) => setNewFileTitle(e.target.value)}
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="field-course" className="field-label">Course</label>
                <select id="field-course"
                  required
                  value={newFileCourse}
                  onChange={(e) => { setNewFileCourse(e.target.value); chooseNoteFolder(""); }}
                  className="field-select"
                >
                  <option value="">Select a course</option>
                  {courseOptionsFor(contributeSemesters)}
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="field-folder" className="field-label">Folder</label>
                <select id="field-folder"
                  required
                  disabled={contributeFolders.length === 0}
                  value={contributeFolders.some((f) => f.id === newFileFolderId) ? newFileFolderId : ""}
                  onChange={(e) => chooseNoteFolder(e.target.value)}
                  className="field-select"
                >
                  <option value="">{newFileCourse ? "Select a folder" : "Select a course first"}</option>
                  {contributeFolders.map((f) => (
                    <option key={f.id} value={f.id}>{f.name}</option>
                  ))}
                </select>
                {newFileCourse && !isFoldersListLoading && contributeFolders.length === 0 && (
                  <p className="text-sm text-muted-foreground">
                    This course has no folder you can add notes to.{" "}
                    {canManageFolders ? (
                      <button
                        type="button"
                        className="font-medium text-foreground underline underline-offset-4"
                        onClick={() => { setIsContributeOpen(false); chooseFolderCourse(newFileCourse); setIsAddFolderOpen(true); }}
                      >
                        Create a folder
                      </button>
                    ) : (
                      "Ask an admin to create one."
                    )}
                  </p>
                )}
              </div>

              {/* Grid: Dept & Year */}
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="field-5" className="field-label">Department</label>
                  <select id="field-5"
                    value={newFileDept}
                    onChange={(e) => setNewFileDept(e.target.value as any)}
                    className="field-select"
                  >
                    <option value="CSE">CSE</option>
                    <option value="EEE">EEE</option>
                    <option value="Civil">Civil</option>
                    <option value="Mechanical">Mechanical</option>
                  </select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="field-6" className="field-label">Year/Sem</label>
                  <select id="field-6"
                    value={newFileYear}
                    onChange={(e) => setNewFileYear(e.target.value as any)}
                    className="field-select"
                  >
                    <option value="1st Year">1st Year</option>
                    <option value="2nd Year">2nd Year</option>
                    <option value="3rd Year">3rd Year</option>
                    <option value="4th Year">4th Year</option>
                  </select>
                </div>
              </div>

              {/* Grid: Type & Uploader */}
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="field-7" className="field-label">Resource Type</label>
                  <select id="field-7"
                    value={newFileType}
                    onChange={(e) => setNewFileType(e.target.value as any)}
                    className="field-select"
                  >
                    <option value="Notes">Notes</option>
                    <option value="Questions">Question Paper</option>
                    <option value="Hand Note">Hand Note</option>
                    <option value="Others Campus Note">Others Campus Note</option>
                  </select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="field-8" className="field-label">Your Name</label>
                  <Input id="field-8"
                    placeholder="Your full name"
                    value={currentUser ? (myName || currentUser.email || "") : newFileUploader}
                    onChange={(e) => setNewFileUploader(e.target.value)}
                    disabled={!!currentUser}
                  />
                </div>
              </div>

              {/* Field: Google Drive URL/ID */}
              <div className="flex flex-col gap-1.5">
                <label htmlFor="field-9" className="field-label">Google Drive Link or File ID</label>
                <Input id="field-9"
                  required
                  placeholder="https://drive.google.com/file/d/FILE_ID/view"
                  value={newFileDriveId}
                  onChange={(e) => setNewFileDriveId(e.target.value)}
                />
                <span className="text-sm text-muted-foreground leading-relaxed">
                  Make sure your file's Google Drive link share setting is set to <strong>"Anyone with the link can view"</strong>.
                </span>
              </div>

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setIsContributeOpen(false)}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                variant="accent"
                >
                  Add file
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* ─── Add Semester Dialog ─────────────────────────────────────── */}
      <Dialog open={isAddSemesterOpen} onOpenChange={(open) => { setIsAddSemesterOpen(open); if (!open) { setAddSemSuccess(false); } }}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {addSemSuccess ? "Saved!" : "Add / Edit Semester"}
            </DialogTitle>
            <DialogDescription>
              Choose a semester and list its courses.
            </DialogDescription>
          </DialogHeader>

          {addSemSuccess ? (
            <div className="flex flex-col items-center justify-center py-12 gap-4 text-center">
              <div className="w-12 h-12 rounded-full bg-accent/20 flex items-center justify-center">
                <Check className="w-8 h-8 text-accent" />
              </div>
              <p className="text-sm font-medium">Semester saved</p>
              <p className="text-sm text-muted-foreground">The courses are now live in the portal.</p>
            </div>
          ) : (
            <form onSubmit={handleAddSemester} className="flex flex-col gap-4">

              {/* Semester Label */}
              <div className="flex flex-col gap-1.5">
                <label htmlFor="field-10" className="field-label">Semester Label</label>
                <select id="field-10"
                  required
                  value={addSemLabel}
                  onChange={(e) => {
                    const val = e.target.value;
                    setAddSemLabel(val);
                    const semester = SEMESTERS.find((s) => s.label === val);
                    if (semester) { setAddSemYear(semester.year); setAddSemNumber(semester.number); }
                  }}
                  className="field-select"
                >
                  <option value="">— Select a semester —</option>
                  {SEMESTERS.map(({ label, title }) => (
                    <option key={label} value={label}>{title}</option>
                  ))}
                </select>
              </div>

              {/* Courses */}
              <div className="flex flex-col gap-3">
                <div className="flex items-center justify-between">
                  <span className="field-label">Courses</span>
                  <button
                    type="button"
                    onClick={() => setAddSemCourses((prev) => [...prev, { code: "", title: "", department: "CSE", creditHours: 3, instructor: "" }])}
                    className="flex min-h-10 cursor-pointer items-center gap-1 rounded-lg text-sm font-medium text-accent-strong underline-offset-4 hover:underline"
                  >
                    <Plus className="w-3 h-3" /> Add Course
                  </button>
                </div>

                <div className="flex flex-col gap-3 max-h-72 overflow-y-auto pr-1">
                  {addSemCourses.map((course, idx) => (
                    <div key={idx} className="p-4 rounded-2xl border border-border bg-slate-50/60 dark:bg-slate-900/40 flex flex-col gap-3">
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-medium text-accent-strong">Course {idx + 1}</span>
                        {addSemCourses.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setAddSemCourses((prev) => prev.filter((_, i) => i !== idx))}
                            aria-label={`Remove course ${idx + 1}`}
                            className="flex size-9 cursor-pointer items-center justify-center rounded-lg text-destructive hover:bg-destructive/10"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div className="flex flex-col gap-1">
                          <label htmlFor={`course-${idx}-11`} className="field-label">Code</label>
                          <Input id={`course-${idx}-11`}
                            placeholder="e.g. CS-201"
                            value={course.code}
                            onChange={(e) => setAddSemCourses((prev) => prev.map((c, i) => i === idx ? { ...c, code: e.target.value } : c))}
                          />
                        </div>
                        <div className="flex flex-col gap-1">
                          <label htmlFor={`course-${idx}-12`} className="field-label">Department</label>
                          <select id={`course-${idx}-12`}
                            value={course.department}
                            onChange={(e) => setAddSemCourses((prev) => prev.map((c, i) => i === idx ? { ...c, department: e.target.value } : c))}
                            className="field-select"
                          >
                            <option>CSE</option><option>EEE</option><option>Civil</option><option>Mechanical</option>
                          </select>
                        </div>
                      </div>

                      <div className="flex flex-col gap-1">
                        <label htmlFor={`course-${idx}-13`} className="field-label">Course Title</label>
                        <Input id={`course-${idx}-13`}
                          placeholder="e.g. Data Structures & Algorithms"
                          value={course.title}
                          onChange={(e) => setAddSemCourses((prev) => prev.map((c, i) => i === idx ? { ...c, title: e.target.value } : c))}
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div className="flex flex-col gap-1">
                          <label htmlFor={`course-${idx}-14`} className="field-label">Credit Hours</label>
                          <Input id={`course-${idx}-14`}
                            type="number"
                            min={1} max={6}
                            value={course.creditHours}
                            onChange={(e) => setAddSemCourses((prev) => prev.map((c, i) => i === idx ? { ...c, creditHours: Number(e.target.value) } : c))}
                          />
                        </div>
                        <div className="flex flex-col gap-1">
                          <label htmlFor={`course-${idx}-15`} className="field-label">Instructor (optional)</label>
                          <Input id={`course-${idx}-15`}
                            placeholder="e.g. Dr. Smith"
                            value={course.instructor ?? ""}
                            onChange={(e) => setAddSemCourses((prev) => prev.map((c, i) => i === idx ? { ...c, instructor: e.target.value } : c))}
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setIsAddSemesterOpen(false)}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                variant="accent"
                  disabled={addSemLoading || !addSemLabel}
                >
                  {addSemLoading ? (
                    <span className="flex items-center gap-2">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" /> Saving…
                    </span>
                  ) : "Save semester"}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* ─── Add Folder Dialog ─────────────────────────────────────── */}
      <Dialog open={isAddFolderOpen} onOpenChange={(open) => { setIsAddFolderOpen(open); if (!open) setAddFolderSuccess(false); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {addFolderSuccess ? "Saved!" : "New folder"}
            </DialogTitle>
            <DialogDescription>
              Group notes by subject.
            </DialogDescription>
          </DialogHeader>

          {addFolderSuccess ? (
            <div className="flex flex-col items-center justify-center py-12 gap-4 text-center">
              <div className="w-12 h-12 rounded-full bg-accent/20 flex items-center justify-center">
                <Check className="w-8 h-8 text-accent" />
              </div>
              <p className="text-sm font-medium">Folder created</p>
              <p className="text-sm text-muted-foreground">You can now add files to it.</p>
            </div>
          ) : (
            <form onSubmit={handleAddFolder} className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="field-folder-course" className="field-label">Course</label>
                <select id="field-folder-course"
                  required
                  value={addFolderCourse}
                  onChange={(e) => chooseFolderCourse(e.target.value)}
                  className="field-select"
                >
                  <option value="">Select a course</option>
                  {courseOptionsFor(contributeSemesters)}
                </select>
                {selectedFolderId && selectedFolder && !!addFolderCourse && addFolderCourse === currentCourseTarget && (
                  <p className="text-sm text-muted-foreground">The new folder goes inside “{selectedFolder}”.</p>
                )}
              </div>

              {/* Folder Name */}
              <div className="flex flex-col gap-1.5">
                <label htmlFor="field-16" className="field-label">Folder / Subject Name</label>
                <Input id="field-16"
                  required
                  placeholder="e.g. Data Structures and Algorithms"
                  value={addFolderLabel}
                  onChange={(e) => setAddFolderLabel(e.target.value)}
                />
              </div>

              {/* Dept & Year */}
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="field-17" className="field-label">Department</label>
                  <select id="field-17"
                    value={addFolderDept}
                    onChange={(e) => setAddFolderDept(e.target.value as any)}
                    className="field-select"
                  >
                    <option value="CSE">CSE</option>
                    <option value="EEE">EEE</option>
                    <option value="Civil">Civil</option>
                    <option value="Mechanical">Mechanical</option>
                  </select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="field-18" className="field-label">Year</label>
                  <select id="field-18"
                    value={addFolderYear}
                    onChange={(e) => setAddFolderYear(e.target.value as any)}
                    className="field-select"
                  >
                    <option value="1st Year">1st Year</option>
                    <option value="2nd Year">2nd Year</option>
                    <option value="3rd Year">3rd Year</option>
                    <option value="4th Year">4th Year</option>
                  </select>
                </div>
              </div>

              {/* Color Selection */}
              <div className="flex flex-col gap-1.5">
                <label htmlFor="field-19" className="field-label">Colour</label>
                <select id="field-19"
                  value={addFolderColor}
                  onChange={(e) => setAddFolderColor(e.target.value as any)}
                  className="field-select"
                >
                  <option value="blue">Blue</option>
                  <option value="yellow">Yellow/Amber</option>
                  <option value="grey">Grey/Slate</option>
                  <option value="red">Red/Rose</option>
                  <option value="green">Green/Emerald</option>
                </select>
              </div>

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setIsAddFolderOpen(false)}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                variant="accent"
                  disabled={addFolderLoading || !addFolderLabel || !addFolderCourse}
                >
                  {addFolderLoading ? (
                    <span className="flex items-center gap-2">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" /> Saving…
                    </span>
                  ) : "Create folder"}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={isRenameFolderOpen} onOpenChange={(open) => {
        setIsRenameFolderOpen(open);
        if (!open) {
          setRenameFolderId(null);
          setRenameFolderName("");
        }
      }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              Rename Folder
            </DialogTitle>
            <DialogDescription>
              Update the folder name. The folder link stays valid because sharing uses the folder id.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleRenameFolder} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="field-20" className="field-label">Folder Name</label>
              <Input id="field-20"
                required
                autoFocus
                value={renameFolderName}
                onChange={(e) => setRenameFolderName(e.target.value)}
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsRenameFolderOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="accent"
                disabled={renameFolderLoading || !renameFolderName.trim()}
              >
                {renameFolderLoading ? (
                  <span className="flex items-center gap-2">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" /> Saving…
                  </span>
                ) : "Save Changes"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* ─── Move Folder Dialog ─────────────────────────────────────── */}
      <Dialog open={isMoveFolderOpen} onOpenChange={(open) => {
        setIsMoveFolderOpen(open);
        if (!open) {
          setMoveFolderId(null);
          setMoveFolderTargetId(null);
        }
      }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              Move Folder
            </DialogTitle>
            <DialogDescription>
              Select a destination folder. Moving a folder into its own descendant is not allowed.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleMoveFolderSubmit} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="field-21" className="field-label">Destination</label>
              <select id="field-21"
                value={moveFolderTargetId || "root"}
                onChange={(e) => setMoveFolderTargetId(e.target.value === "root" ? null : e.target.value)}
                className="field-select"
              >
                {isAdmin && <option value="root">All files (no course)</option>}
                <optgroup label="Folders">
                  {allFoldersList
                    .filter((f) => f.id !== moveFolderId && f.canManage)
                    .map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name} ({f.courseCode ?? f.department}, {f.year})
                      </option>
                    ))}
                </optgroup>
                {courseOptionsFor(contributeSemesters)}
              </select>
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsMoveFolderOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="accent"
              >
                Move Folder
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {editingNote && (
        <EditNoteDialog
          key={editingNote.id}
          note={editingNote}
          folders={allFoldersList}
          courseOf={(folder) => topFolderOf(folder).courseCode ?? null}
          onClose={() => setEditingNote(null)}
          onSaved={() => { setEditingNote(null); void reloadDirectory(); }}
        />
      )}
      {historyNote && (
        <NoteHistoryDialog
          key={historyNote.id}
          note={historyNote}
          onClose={() => setHistoryNote(null)}
          onSaved={() => { setHistoryNote(null); void reloadDirectory(); }}
        />
      )}

      {reportingNote && (
        <ReportDialog
          key={reportingNote.id}
          note={reportingNote}
          onClose={() => setReportingNote(null)}
          onSent={() => { if (me?.role !== "student") void loadWaitingReports(); }}
          onShowReports={() => { setReportingNote(null); navigate({ view: "reports" }); }}
        />
      )}

      {/* ─── First sign-in: semester ─────────────────────────────────── */}
      <Dialog open={isSemesterAskOpen} onOpenChange={setIsSemesterAskOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Which semester are you in?</DialogTitle>
            <DialogDescription>
              You will see notes for this semester and earlier. You cannot change it yourself later.
            </DialogDescription>
          </DialogHeader>
          <form
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              void chooseMySemester(Number(new FormData(event.currentTarget).get("semester")));
            }}
          >
            <div className="flex flex-col gap-1.5">
              <label htmlFor="my-semester" className="field-label">Semester</label>
              <select id="my-semester" name="semester" required defaultValue="" className="field-select">
                <option value="">Select a semester</option>
                {SEMESTERS.map(({ number, title }) => (
                  <option key={number} value={number}>{title}</option>
                ))}
              </select>
            </div>
            {accountMessage && <p role="alert" className="text-sm text-destructive">{accountMessage}</p>}
            <DialogFooter>
              <Button type="submit" variant="accent">Save semester</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

    </div>
  );
}
