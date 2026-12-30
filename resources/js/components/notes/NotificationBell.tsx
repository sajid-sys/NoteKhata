import { useCallback, useEffect, useRef, useState } from "react";
import { Popover } from "@base-ui/react/popover";
import { Bell } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { fetchWithAuth, sendWithAuth } from "@/lib/api";
import { cn } from "@/lib/utils";

/** A notification as /api/notices returns it. */
interface Notice {
  id: string;
  title: string;
  text: string;
  /** Null when there is nothing left to open. */
  href: string | null;
  isRead: boolean;
  createdAt: string;
}

const PAGE_SIZE = 20;
const CHECK_EVERY_MS = 60_000;

interface Props {
  onOpen: (href: string) => void;
  /** Something new arrived while the page was open. */
  onNew: () => void;
}

/** The bell in the top bar, with the number of unread notifications and the list. */
export function NotificationBell({ onOpen, onNew }: Props) {
  const [notices, setNotices] = useState<Notice[] | null>(null);
  const [unread, setUnread] = useState(0);
  const [total, setTotal] = useState(0);
  const [isOpen, setIsOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const newestId = useRef<string | null | undefined>(undefined);
  const latestLoad = useRef(0);
  const announce = useRef(onNew);
  useEffect(() => {
    announce.current = onNew;
  });

  const load = useCallback(async (page = 1) => {
    const load = ++latestLoad.current;
    try {
      const res = await fetchWithAuth(`/api/notices?page=${page}&limit=${PAGE_SIZE}`);
      if (load !== latestLoad.current) return;
      if (!res.success) throw new Error(res.error);
      const rows: Notice[] = res.data;
      // Reloading the first page keeps the older ones that were already on screen.
      setNotices((prev) => {
        const fresh = new Set(rows.map((notice) => notice.id));
        const others = (prev ?? []).filter((notice) => !fresh.has(notice.id));
        return page === 1 ? [...rows, ...others] : [...others, ...rows];
      });
      setUnread(res.unread);
      setTotal(res.pagination.total);
      setError(null);
      if (page === 1) {
        const newest = rows[0]?.id ?? null;
        if (newestId.current !== undefined && newest !== newestId.current) announce.current();
        newestId.current = newest;
      }
    } catch (err) {
      if (load === latestLoad.current) setError(err instanceof Error ? err.message : "Notifications could not be loaded");
    }
  }, []);

  // Checks again every minute while the page is in view, and on coming back to it.
  useEffect(() => {
    const check = () => {
      if (document.visibilityState === "visible") void load();
    };
    check();
    const timer = setInterval(check, CHECK_EVERY_MS);
    document.addEventListener("visibilitychange", check);
    return () => {
      latestLoad.current++;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [load]);

  const markRead = async (notice?: Notice) => {
    latestLoad.current++; // an answer on its way would bring the old state back
    setNotices((prev) => prev && prev.map((item) => (!notice || item.id === notice.id ? { ...item, isRead: true } : item)));
    setUnread((count) => (notice ? Math.max(0, count - 1) : 0));
    try {
      await sendWithAuth("PATCH", "/api/notices", notice ? { id: notice.id } : { all: true });
    } catch {
      void load();
    }
  };

  const open = (notice: Notice) => {
    if (!notice.isRead) void markRead(notice);
    if (!notice.href) return;
    setIsOpen(false);
    onOpen(notice.href);
  };

  return (
    <Popover.Root
      open={isOpen}
      onOpenChange={(next) => {
        setIsOpen(next);
        if (next) void load();
      }}
    >
      <Popover.Trigger
        aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
        title="Notifications"
        className={cn(buttonVariants({ variant: "ghost", size: "icon" }), "relative shrink-0")}
      >
        <Bell />
        {unread > 0 && (
          <span aria-hidden="true" className="absolute top-0 right-0 min-w-5 rounded-full bg-accent px-1 text-center text-xs leading-5 font-medium text-accent-foreground tabular-nums">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner align="end" sideOffset={8} collisionPadding={16} className="z-50 outline-none">
          <Popover.Popup className="flex max-h-[min(32rem,var(--available-height))] w-[min(24rem,calc(100vw-2rem))] origin-(--transform-origin) flex-col overflow-hidden rounded-xl border bg-popover text-popover-foreground shadow-lg shadow-black/10 transition-[transform,opacity] duration-150 ease-(--ease-out) outline-none data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0">
            <div className="flex min-h-14 items-center justify-between gap-2 border-b py-2 pr-2 pl-4">
              <Popover.Title className="font-medium">Notifications</Popover.Title>
              {unread > 0 && <Button variant="ghost" size="sm" onClick={() => void markRead()}>Mark all as read</Button>}
            </div>
            {error && <p role="alert" className="m-3 rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
            {!notices?.length ? (
              !error && <p className="px-4 py-10 text-center text-sm text-muted-foreground">{notices ? "No notifications yet." : "Loading…"}</p>
            ) : (
              <ul className="divide-y overflow-y-auto overscroll-contain">
                {notices.map((notice) => (
                  <li key={notice.id}>
                    <button
                      type="button"
                      onClick={() => open(notice)}
                      className={`flex w-full gap-3 px-4 py-3 text-left text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset ${
                        notice.href || !notice.isRead ? "cursor-pointer hover:bg-muted" : "cursor-default"
                      }`}
                    >
                      <span aria-hidden="true" className={`mt-1.5 size-2 shrink-0 rounded-full ${notice.isRead ? "" : "bg-accent"}`} />
                      <span className="min-w-0">
                        <span className={`block ${notice.isRead ? "" : "font-medium"}`}>
                          {!notice.isRead && <span className="sr-only">Unread: </span>}
                          {notice.title}
                        </span>
                        <span className="block break-words text-muted-foreground">{notice.text}</span>
                        <span className="block text-muted-foreground">
                          {new Date(notice.createdAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}
                          {!notice.href && ", no longer available"}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
                {notices.length < total && (
                  <li className="p-2 text-center">
                    <Button variant="ghost" size="sm" onClick={() => void load(Math.floor(notices.length / PAGE_SIZE) + 1)}>Show older</Button>
                  </li>
                )}
              </ul>
            )}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
