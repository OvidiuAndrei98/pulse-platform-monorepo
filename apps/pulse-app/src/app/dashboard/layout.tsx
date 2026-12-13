import type { Metadata } from "next";
import { DashboardAccessGuard } from "./components/DashboardAccessGuard";
import { StudioAccountPage } from "@/features/studio/StudioAccountPage";

export const metadata: Metadata = { title: "SPOTTR Studio", robots: "noindex" };

export default function OrganizerLayout({ children }: { children: React.ReactNode }) {
  return <DashboardAccessGuard><StudioAccountPage>{children}</StudioAccountPage></DashboardAccessGuard>;
}
