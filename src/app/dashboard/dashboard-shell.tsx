"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  DashboardFooter,
  DashboardNavigation,
  NavItems,
  SelectProject,
  SelectService,
  type MigrationService,
} from "@/components";
import { useProjectContext } from "@/context";
import { CreditWallet } from "@/components/credits/credit-wallet";
import { CreditPurchaseModal } from "@/app/dashboard/[projects]/export/[resources]/credit-purchase-modal";
import {
  getDashboardProjectPath,
  getDashboardChildPathFromPathname,
  isShopifyProject,
  SHOPIFY_TO_WP_PATH,
  WP_TO_SHOPIFY_PATH,
} from "@/lib/dashboard-routes";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Coins, History, LayoutDashboard, Plus, Settings } from "lucide-react";
import { usePathname, useParams } from "next/navigation";

export interface DashboardShellProps {
  children: ReactNode;
  user: { id: string; name: string; email: string };
  projects: string[];
}

export function DashboardShell({
  children,
  user,
  projects,
}: DashboardShellProps) {
  const [drawerClosed, setDrawerClosed] = useState<boolean>(true);
  const { setAllProjects, activeProject, setActiveProject } =
    useProjectContext();
  const [selectedService, setSelectedService] =
    useState<MigrationService>(SHOPIFY_TO_WP_PATH);
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [showCreditPurchase, setShowCreditPurchase] = useState(false);
  const [creditBalance, setCreditBalance] = useState<number | null>(null);
  const router = useRouter();
  const pathname = usePathname();
  const params = useParams<{ projects?: string }>();
  // Fall back to the active project, then to the first known project, so nav
  // links always carry a project segment. A project-less link like
  // "/dashboard/wp-to-shopify" is matched by the [projects] route (which
  // treats "wp-to-shopify" as a project name and redirects to
  // shopify-to-wp), which made the first click appear to flip back.
  const routeProject =
    typeof params.projects === "string"
      ? decodeURIComponent(params.projects)
      : (activeProject ?? projects[0] ?? null);
  const pathAfterProject = pathname.split("/").filter(Boolean).slice(3); // /dashboard/{project}/... -> segments after the project
  const currentChildPath = getDashboardChildPathFromPathname(pathname);

  const profileMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (
      currentChildPath === SHOPIFY_TO_WP_PATH ||
      currentChildPath === WP_TO_SHOPIFY_PATH
    ) {
      setSelectedService(currentChildPath);
      return;
    }

    // Settings and export-job pages are service-neutral. Infer the service
    // from the current project so the two header selectors remain coherent.
    if (routeProject) {
      setSelectedService(
        isShopifyProject(routeProject)
          ? SHOPIFY_TO_WP_PATH
          : WP_TO_SHOPIFY_PATH,
      );
    }
  }, [currentChildPath, routeProject]);

  const navItems: NavItems[] = [
    {
      icon: <LayoutDashboard className="h-4 w-4" />,
      link: routeProject
        ? getDashboardProjectPath(routeProject, selectedService)
        : "/dashboard",
      title: "Dashboard",
    },
    {
      icon: <History className="h-4 w-4" />,
      link: routeProject
        ? `/dashboard/${encodeURIComponent(routeProject)}/export-jobs`
        : "/dashboard/export-jobs",
      title: "Export Jobs",
    },
    {
      icon: <Settings className="h-4 w-4" />,
      link: routeProject
        ? `/dashboard/${encodeURIComponent(routeProject)}/settings`
        : "/dashboard/settings",
      title: "Settings",
    },
  ];

  const sidebarWidth = drawerClosed ? "w-16" : "w-16 md:w-72";

  const profileNav: {
    title: string;
    link?: string;
    onClick?: () => void;
    mobileOnly?: boolean;
  }[] = [
    {
      title: "Export Jobs",
      mobileOnly: true,
      link: routeProject
        ? `/dashboard/${encodeURIComponent(routeProject)}/export-jobs`
        : "/dashboard/export-jobs",
    },
    {
      title: "Settings",
      mobileOnly: true,
      link: routeProject
        ? `/dashboard/${encodeURIComponent(routeProject)}/settings`
        : "/dashboard/settings",
    },
    {
      title: "Log out",
      onClick: async () => {
        const res = await fetch("/api/db/user/sign-out", {
          method: "POST",
        });

        if (!res.ok) {
          const errorRes: any = await res.json();
          console.error(errorRes.message);
        }

        if (res.ok) {
          router.replace("/auth/sign-in");
          router.refresh();
        }
      },
    },
  ];

  const toggleProfileMenu = () => {
    return setShowProfileMenu((prev) => !prev);
  };

  const refreshCreditBalance = async () => {
    const response = await fetch("/api/credits/balance", { cache: "no-store" });
    if (!response.ok) throw new Error("Failed to load credits");
    const data = await response.json();
    if (data?.success && Number.isFinite(Number(data.balance))) {
      setCreditBalance(Number(data.balance));
    }
  };

  useEffect(() => {
    let cancelled = false;
    refreshCreditBalance().catch(() => {
      if (!cancelled) setCreditBalance(null);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (projects.length === 0) return;
    setAllProjects(projects);
  }, [projects, setAllProjects]);

  useEffect(() => {
    // Set active project from URL if not already set
    if (routeProject && routeProject !== activeProject) {
      setActiveProject(routeProject);
    }
  }, [routeProject]);

  useEffect(() => {
    const handleClickOutsideProfileMenu = (e: MouseEvent) => {
      if (
        profileMenuRef.current &&
        !profileMenuRef.current.contains(e.target as Node)
      ) {
        setShowProfileMenu(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutsideProfileMenu);

    return () => {
      document.removeEventListener("mousedown", handleClickOutsideProfileMenu);
    };
  }, []);

  return (
    <div className="flex h-screen">
      <div
        onMouseEnter={() => {
          if (window.innerWidth >= 768) {
            setDrawerClosed(false);
          }
        }}
        onMouseLeave={() => {
          if (window.innerWidth >= 768) {
            setDrawerClosed(true);
          }
        }}
        className={`${sidebarWidth} flex flex-col justify-between border-r border-primary/10 py-5 transition-all duration-200 ${
          drawerClosed ? "px-3" : "px-5"
        }`}
      >
        <div
          className={`flex flex-col gap-8 ${
            drawerClosed ? "items-center" : "items-stretch"
          }`}
        >
          <Link
            href="/dashboard"
            className={`flex h-10 items-center overflow-hidden rounded-md text-primary ${
              drawerClosed ? "w-10 justify-center" : "w-full gap-2.5 px-1"
            }`}
            aria-label="Migration Master dashboard"
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary text-xs font-bold text-primary-foreground">
              MM
            </span>
            <span
              className={`overflow-hidden whitespace-nowrap text-sm font-semibold transition-all duration-200 ${
                drawerClosed ? "w-0 opacity-0" : "w-auto opacity-100"
              }`}
            >
              Migration Master
            </span>
          </Link>
          <DashboardNavigation navItems={navItems} collapsed={drawerClosed} />
        </div>
        <DashboardFooter collapsed={drawerClosed} />
      </div>
      <div className="min-w-0 flex-1 overflow-y-auto">
        <div className="flex min-h-16 w-full flex-wrap items-center justify-between gap-2 border-b border-primary/10 px-3 py-2 sm:gap-3 sm:px-4">
          <nav className="flex min-w-0 flex-1 items-center gap-1.5 text-sm text-primary/60 sm:gap-2">
            <div className="min-w-0 max-w-[46%] sm:max-w-none">
              <SelectService
                value={selectedService}
                onChange={setSelectedService}
              />
            </div>
            <span className="hidden text-primary/25 sm:inline">/</span>
            <div className="min-w-0 max-w-[46%] sm:max-w-none">
              <SelectProject servicePath={selectedService} />
            </div>

            {routeProject && pathAfterProject.length > 0 && (
              <span className="hidden min-w-0 truncate text-primary/50 lg:inline">
                /{" "}
                {pathAfterProject[pathAfterProject.length - 1].replaceAll(
                  "-",
                  " ",
                )}
              </span>
            )}
          </nav>

          {/* Right side: credits and profile */}
          <div className="flex items-center gap-3 sm:gap-4">
            <div className="hidden sm:block">
              <CreditWallet
                balance={creditBalance}
                onPurchase={() => setShowCreditPurchase(true)}
              />
            </div>
            {/* Profile icon with dropdown */}
            <div
              className="relative"
              onClick={toggleProfileMenu}
              ref={profileMenuRef}
            >
              <div className="flex items-center gap-1 cursor-pointer">
                <div className="h-8 w-8 flex items-center justify-center rounded-full bg-primary/20 text-primary font-medium uppercase">
                  {user.name?.charAt(0)}
                </div>
              </div>
              {showProfileMenu && (
                <div className="absolute right-0 mt-2 w-56 overflow-hidden rounded-xl border border-primary/10 bg-card p-1.5 shadow-xl z-20">
                  <div className="border-b border-primary/10 px-2.5 pb-2 pt-1.5 sm:hidden">
                    <div className="flex items-center justify-between text-xs">
                      <span className="flex items-center gap-1.5 text-primary/55">
                        <Coins className="h-3.5 w-3.5" /> Credits available
                      </span>
                      <span className="font-semibold tabular-nums text-primary/90">
                        {creditBalance === null
                          ? "Loading…"
                          : creditBalance.toLocaleString()}
                      </span>
                    </div>
                    <div className="mt-2 grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setShowProfileMenu(false);
                          setShowCreditPurchase(true);
                        }}
                        className="flex items-center justify-center gap-1.5 rounded-lg bg-primary px-2 py-2 text-xs font-medium text-primary-foreground"
                      >
                        <Plus className="h-3.5 w-3.5" /> Buy credits
                      </button>
                    </div>
                  </div>
                  {profileNav &&
                    profileNav.map((item) => {
                      return (
                        <Link
                          key={item.title}
                          href={item.link !== undefined ? item.link : ""}
                          className={`block px-4 py-2 text-sm text-primary/80 hover:bg-primary/10 ${
                            item.mobileOnly ? "md:hidden" : ""
                          }`}
                          onClick={item.onClick}
                        >
                          {item.title}
                        </Link>
                      );
                    })}
                </div>
              )}
            </div>
          </div>
        </div>
        <div className="p-5">{children}</div>
      </div>
      <CreditPurchaseModal
        open={showCreditPurchase}
        onOpenChange={setShowCreditPurchase}
        requiredCredits={1}
        purchaseMode="wallet"
        onPaymentSuccess={async () => {
          await refreshCreditBalance();
        }}
      />
    </div>
  );
}
