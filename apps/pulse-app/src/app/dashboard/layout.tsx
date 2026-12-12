import { Metadata } from "next";
import "./studio.css";
import { OrganizerHeader, OrganizerSidebar } from "./components/DashboardSidebar";
import { DashboardAccessGuard } from "./components/DashboardAccessGuard";
import { resources } from "@packages/app-core/i18n/resources";

export const metadata: Metadata = {
  title: resources.en.translation.metadata.organizerTitle,
  description: resources.en.translation.metadata.organizerDescription,
};

export default function OrganizerLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <DashboardAccessGuard>
      <div className="min-h-dvh bg-black">
        <OrganizerSidebar />
        <div className="studio-content min-w-0 lg:pl-60">
          <OrganizerHeader />
          {children}
        </div>
      </div>
    </DashboardAccessGuard>
  );
}
