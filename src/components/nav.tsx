"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [["/overview", "Overview"], ["/request", "Capacity request"], ["/schedule", "Schedule"], ["/sites", "Site numbers"], ["/decisions", "Decisions"]];

export function Nav() {
  const path = usePathname();
  return (
    <nav className="flex flex-wrap gap-x-1">
      {LINKS.map(([href, label]) => {
        const here = path === href;
        return (
          <Link key={href} href={href} aria-current={here ? "page" : undefined} className={`rounded-md px-3 py-2 text-sm font-semibold ${here ? "bg-accent-soft text-ink" : "text-muted hover:text-ink"}`}>
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
