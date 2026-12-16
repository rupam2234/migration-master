"use client";

import { PiIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ReactNode } from "react";

export type NavItems = {
  title: string;
  link?: string;
  icon?: ReactNode;
};

export function DashboardNavigation({
  collapsed,
  navItems,
}: {
  collapsed: boolean;
  navItems: NavItems[];
}) {
  const pathname = usePathname();

  return (
    <div className={collapsed ? "flex flex-col items-center" : undefined}>
      {navItems &&
        navItems.map((item) => {
          const isActive =
            !!item.link &&
            (pathname === item.link || pathname.startsWith(`${item.link}/`));
          return (
            <Link
              href={item.link ?? "#"}
              key={item.title}
              title={collapsed ? item.title : undefined}
              className={`flex items-center rounded-sm text-sm font-medium whitespace-nowrap transition-colors ${
                collapsed
                  ? `h-10 w-10 justify-center gap-0 p-1 ${
                      isActive
                        ? "text-primary"
                        : "text-primary/80 hover:bg-primary/10"
                    }`
                  : `h-10 w-full gap-2 px-2 ${
                      isActive
                        ? "bg-primary/10 text-primary"
                        : "text-primary/80 hover:bg-primary/10"
                    }`
              }`}
            >
              <span
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md transition-colors ${
                  collapsed && isActive ? "bg-primary/10" : ""
                }`}
              >
                {item.icon ?? <PiIcon size={12} />}
              </span>

              <span
                className={`overflow-hidden transition-all duration-200 ${
                  collapsed ? "hidden" : "w-auto opacity-100"
                }`}
              >
                {item.title}
              </span>
            </Link>
          );
        })}
    </div>
  );
}
