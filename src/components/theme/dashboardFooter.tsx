"use client";

import { CopyrightIcon, LightbulbIcon } from "lucide-react";
import Link from "next/link";
import { ReactNode } from "react";

type FooterNavItems = {
  icon: ReactNode;
  title: ReactNode;
};

export function DashboardFooter({ collapsed }: { collapsed: boolean }) {
  const year = new Date().getFullYear();

  const items: FooterNavItems[] = [
    {
      icon: <LightbulbIcon size={18} className="fill-orange-200" />,
      title: <Link href={"/blog"}>Blog & Support docs</Link>,
    },
    {
      icon: <CopyrightIcon size={18} className="fill-gray-300" />,
      title: <Link href={"/"}>Migration Master | {year}</Link>,
    },
  ];

  return (
    <div
      className={`flex flex-col justify-end gap-1 ${
        collapsed ? "items-center" : "items-start"
      }`}
    >
      {items &&
        items.map((item, index) => {
          return (
            <div
              key={index}
              className={`flex items-center text-sm whitespace-nowrap text-primary/60 ${
                collapsed
                  ? "h-10 w-10 justify-center"
                  : "h-10 justify-start gap-2"
              }`}
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center text-[18px]">
                {item.icon}
              </span>
              <span
                className={`overflow-hidden hover:underline transition-all duration-200 ${collapsed ? "w-0 opacity-0" : "w-auto opacity-100"}`}
              >
                {item.title}
              </span>
            </div>
          );
        })}
    </div>
  );
}
