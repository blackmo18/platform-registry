"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ComponentProps } from "react";
import { setHash } from "../state/hash";

/**
 * A link that may point at a node on the current page. Same page: only the hash changes (no
 * navigation). Other page: a normal client-side navigation, and the new page reads the hash.
 */
export function HashLink({ href, onClick, ...rest }: ComponentProps<typeof Link> & { href: string }) {
  const pathname = usePathname();
  const [path, hash] = href.split("#");
  if (path === pathname || path === "")
    return (
      <a
        href={href}
        {...rest}
        onClick={(e) => {
          e.preventDefault();
          setHash(hash ?? null);
          onClick?.(e);
        }}
      />
    );
  return <Link href={href} onClick={onClick} {...rest} />;
}
