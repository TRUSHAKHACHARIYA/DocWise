import { ReactNode } from "react";
import AuthGuard from "@/components/auth/AuthGuard";
import DashboardShell from "@/components/dashboard/DashboardShell";
import FeedbackWidget from "@/components/dashboard/FeedbackWidget";

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <AuthGuard>
      <div className="flex min-h-screen bg-[var(--cream)] transition-colors duration-300">
        <DashboardShell>{children}</DashboardShell>
        <FeedbackWidget />
      </div>
    </AuthGuard>
  );
}
