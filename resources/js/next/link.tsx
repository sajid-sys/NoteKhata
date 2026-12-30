import type { ComponentProps, MouseEvent } from "react";
import { useRouter } from "./navigation";

type LinkProps = ComponentProps<"a"> & { href: string; scroll?: boolean };

/** Stand-in for `next/link`: a real anchor that navigates without a reload. */
export default function Link({ href, scroll, onClick, ...props }: LinkProps) {
  const router = useRouter();

  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event);
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey || event.ctrlKey || event.shiftKey || event.altKey ||
      (props.target && props.target !== "_self") ||
      href.startsWith("#") // the browser scrolls to the section itself
    ) {
      return;
    }
    event.preventDefault();
    router.push(href, { scroll });
  };

  return <a {...props} href={href} onClick={handleClick} />;
}
