import "../css/fonts.css";
import "../css/app.css";
import { lazy, Suspense, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Loader2 } from "lucide-react";
import { usePathname } from "next/navigation";
import { titleFor } from "./titles";

if (localStorage.getItem("theme") === "dark") document.documentElement.classList.add("dark");

const loadHome = () => import("./pages/HomePage");
const loadNotes = () => import("./pages/NotesShell");
const HomePage = lazy(loadHome);
const NotesShell = lazy(loadNotes);

const isNotes = (pathname: string) => /^\/notes(\/|$)/.test(pathname);

function NotesFallback() {
  return (
    <div className="flex h-screen w-screen items-center justify-center bg-[#f3f5f6] dark:bg-[#071412] text-foreground dark:text-teal-50">
      <div className="flex flex-col items-center gap-3">
        <Loader2 className="w-8 h-8 animate-spin text-accent" />
        <span className="text-sm font-semibold text-muted-foreground">Loading Notes Dashboard...</span>
      </div>
    </div>
  );
}

function App() {
  const pathname = usePathname();
  useEffect(() => {
    document.title = titleFor(pathname);
  }, [pathname]);

  return isNotes(pathname) ? (
    <Suspense fallback={<NotesFallback />}>
      <NotesShell>{null}</NotesShell>
    </Suspense>
  ) : (
    <Suspense fallback={null}>
      <HomePage />
    </Suspense>
  );
}

// Live reload can run this file twice on one page, so the root is kept on the element.
const container = document.getElementById("app") as HTMLElement & { reactRoot?: Root };
// The home page arrives prerendered: keep it on screen until its code is ready.
const ready = isNotes(window.location.pathname) ? Promise.resolve() : loadHome();
void ready.then(() => (container.reactRoot ??= createRoot(container)).render(<App />));
