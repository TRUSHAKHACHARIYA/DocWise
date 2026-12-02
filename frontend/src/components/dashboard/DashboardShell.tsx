"use client";

import { ReactNode, useCallback, useState } from "react";
import Sidebar from "@/components/dashboard/Sidebar";
import DashboardHeader from "@/components/dashboard/DashboardHeader";
import VerificationBanner from "@/components/auth/VerificationBanner";

export default function DashboardShell({ children }: { children: ReactNode }) {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const closeMobileNav = useCallback(() => setMobileNavOpen(false), []);

  return (
    <>
      <Sidebar mobileOpen={mobileNavOpen} onMobileClose={closeMobileNav} />

      <div className="flex-1 flex flex-col min-w-0">
        <VerificationBanner />
        <DashboardHeader onMenuClick={() => setMobileNavOpen(true)} />

        <main className="flex-1 overflow-y-auto p-6 lg:p-8 animate-fade-in">
          {children}
        </main>
      </div>
    </>
  );
}
