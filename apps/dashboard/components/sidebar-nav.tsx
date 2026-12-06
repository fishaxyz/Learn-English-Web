"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import * as I from "./icons";

const ICONS = {
  home: I.HomeIcon,
  book: I.BookIcon,
  headphones: I.HeadphonesIcon,
  layers: I.LayersIcon,
  question: I.QuestionIcon,
  article: I.ArticleIcon,
  mic: I.MicIcon,
  image: I.ImageIcon,
  sparkles: I.SparklesIcon,
  tag: I.TagIcon,
  collection: I.CollectionIcon,
  users: I.UsersIcon,
  settings: I.SettingsIcon,
};

export type NavItem = {
  label: string;
  icon: keyof typeof ICONS;
  /** Where it goes; sections without one aren't built yet and show "Soon". */
  href?: string;
  /** Paths that also count as this section. */
  also?: string[];
  /** Only the exact path counts (the Dashboard home). */
  exact?: boolean;
};

const isCurrent = (path: string, item: NavItem) =>
  !!item.href &&
  (path === item.href ||
    (!item.exact && path.startsWith(`${item.href}/`)) ||
    (item.also ?? []).some((p) => path === p || path.startsWith(`${p}/`)));

const row = "flex items-center gap-3 rounded-full px-3 py-1.5 text-sm whitespace-nowrap";

/** One group of sidebar links. The current section is a filled violet pill; unbuilt sections are greyed with "Soon". */
export function SidebarNav({ title, items }: { title?: string; items: NavItem[] }) {
  const path = usePathname();
  return (
    <div className="flex shrink-0 gap-1 lg:flex-col">
      {title ? (
        <p className="hidden px-3 pt-3 pb-1 text-xs font-bold tracking-wider text-muted uppercase lg:block">{title}</p>
      ) : null}
      <ul className="flex gap-1 lg:flex-col">
        {items.map((item) => {
          const Icon = ICONS[item.icon];
          const icon = (
            <span className="grid size-7 shrink-0 place-items-center rounded-full bg-accent-soft text-accent group-aria-[current=page]:bg-on-accent/20 group-aria-[current=page]:text-on-accent">
              <Icon />
            </span>
          );
          if (!item.href) {
            return (
              <li key={item.label} className="hidden lg:block">
                <span aria-disabled="true" className={`${row} cursor-default text-muted/70`}>
                  {icon}
                  {item.label}
                  <span className="ml-auto rounded-full bg-paper px-1.5 text-[10px] font-bold tracking-wider text-muted uppercase">
                    Soon
                  </span>
                </span>
              </li>
            );
          }
          return (
            <li key={item.label}>
              <Link
                href={item.href}
                aria-current={isCurrent(path, item) ? "page" : undefined}
                className={`group ${row} font-semibold text-ink hover:bg-accent-soft hover:text-accent focus-visible:outline-2 focus-visible:outline-accent aria-[current=page]:bg-gradient-to-br aria-[current=page]:from-accent aria-[current=page]:to-accent-strong aria-[current=page]:font-bold aria-[current=page]:text-on-accent aria-[current=page]:shadow-button`}
              >
                {icon}
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
