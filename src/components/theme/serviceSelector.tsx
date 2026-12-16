"use client";

import {
  getDashboardProjectPath,
  getSuitableProjects,
  SHOPIFY_TO_WP_PATH,
  WP_TO_SHOPIFY_PATH,
} from "@/lib/dashboard-routes";
import { useProjectContext } from "@/context";
import NavIcons from "./navicons";
import { ChevronsUpDownIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

export type MigrationService =
  typeof SHOPIFY_TO_WP_PATH | typeof WP_TO_SHOPIFY_PATH;

const SERVICES: {
  value: MigrationService;
  label: string;
  shortLabel: string;
  description: string;
  sourceIcon: string;
}[] = [
  {
    value: SHOPIFY_TO_WP_PATH,
    label: "Shopify to WordPress",
    shortLabel: "Shopify → WP",
    description: "Export a Shopify store",
    sourceIcon: "/images/shopify-logo.png",
  },
  {
    value: WP_TO_SHOPIFY_PATH,
    label: "WordPress to Shopify",
    shortLabel: "WP → Shopify",
    description: "Import a WordPress site",
    sourceIcon: "/images/wordpress-logo.png",
  },
];

export function SelectService({
  value,
  onChange,
}: {
  value: MigrationService;
  onChange: (service: MigrationService) => void;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const { allProjects, activeProject } = useProjectContext();
  const router = useRouter();
  const selected = SERVICES.find((service) => service.value === value)!;

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (!containerRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    }

    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  function selectService(service: MigrationService) {
    setOpen(false);
    if (service === value) return;

    onChange(service);

    const suitableProjects = getSuitableProjects(allProjects, service);
    const project =
      suitableProjects.find((candidate) => candidate === activeProject) ??
      suitableProjects[0];

    if (project) {
      router.push(getDashboardProjectPath(project, service));
    } else {
      router.push("/dashboard/new-project");
    }
  }

  return (
    <div ref={containerRef} className="relative min-w-0">
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        className={`flex w-full min-w-0 items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-left text-sm font-semibold transition-colors sm:w-auto ${
          open
            ? "border-primary/30 bg-primary/10 text-primary"
            : "border-transparent bg-primary/5 text-primary/80 hover:border-primary/20 hover:bg-primary/10"
        }`}
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <span className="flex min-w-0 items-center gap-1.5">
          <NavIcons
            size={16}
            imagePath={selected.sourceIcon}
            alt_text="Service source"
          />
          <span className="truncate">
            <span className="hidden sm:inline">{selected.label}</span>
            <span className="sm:hidden">{selected.shortLabel}</span>
          </span>
        </span>
        <ChevronsUpDownIcon
          size={14}
          className="shrink-0 text-primary/60"
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label="Migration service"
          className="absolute left-0 top-full z-40 mt-1 w-72 max-w-[calc(100vw-2rem)] overflow-hidden rounded-lg border border-border bg-popover p-1.5 text-popover-foreground shadow-xl"
        >
          {SERVICES.map((service) => {
            const isSelected = service.value === value;
            const projectCount = getSuitableProjects(
              allProjects,
              service.value,
            ).length;

            return (
              <button
                key={service.value}
                type="button"
                role="option"
                aria-selected={isSelected}
                onClick={() => selectService(service.value)}
                className={`flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left transition-colors hover:bg-accent hover:text-accent-foreground ${
                  isSelected ? "bg-primary/5" : ""
                }`}
              >
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5 text-sm font-semibold">
                    <NavIcons
                      size={16}
                      imagePath={service.sourceIcon}
                      alt_text="Service source"
                    />
                    <span className="truncate">{service.label}</span>
                  </span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    {service.description}
                  </span>
                </span>
                <span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                  {projectCount}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
