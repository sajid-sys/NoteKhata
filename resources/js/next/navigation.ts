/**
 * Stand-in for `next/navigation`, so the screens from the Next.js app run
 * unchanged. The URL is the only state: hooks subscribe to history changes.
 */
import { useMemo, useSyncExternalStore } from "react";

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

function subscribe(listener: () => void) {
  if (listeners.size === 0) window.addEventListener("popstate", notify);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) window.removeEventListener("popstate", notify);
  };
}

interface NavigateOptions {
  scroll?: boolean;
}

/** How many pages of this site come before this one; kept by the browser, so it survives a refresh. */
const depth = (): number => window.history.state?.depth ?? 0;

function go(method: "pushState" | "replaceState", href: string, { scroll = true }: NavigateOptions = {}) {
  const url = new URL(href, window.location.href);
  if (url.origin !== window.location.origin) {
    window.location.assign(url);
    return;
  }
  // Opening the page already on screen must not add a step to go back through.
  const isNew = method === "pushState" && url.href !== window.location.href;
  window.history[isNew ? "pushState" : "replaceState"]({ depth: depth() + (isNew ? 1 : 0) }, "", url);
  notify();
  if (scroll) window.scrollTo(0, 0);
}

const router = {
  push: (href: string, options?: NavigateOptions) => go("pushState", href, options),
  replace: (href: string, options?: NavigateOptions) => go("replaceState", href, options),
  back: () => window.history.back(),
  forward: () => window.history.forward(),
};

export const useRouter = () => router;

export const usePathname = () =>
  useSyncExternalStore(subscribe, () => window.location.pathname, () => "/");

/** Whether going back stays on this site. */
export const useCanGoBack = () => useSyncExternalStore(subscribe, () => depth() > 0, () => false);

export function useSearchParams() {
  const search = useSyncExternalStore(subscribe, () => window.location.search, () => "");
  return useMemo(() => new URLSearchParams(search), [search]);
}
