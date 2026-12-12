import type { Metadata } from "next";
import { StudioWorkspace } from "@/features/studio/StudioWorkspace";

export const metadata: Metadata = { title: "SPOTTR Studio", robots: "noindex" };

export default function Layout({ children }: { children: React.ReactNode }) {
  return <StudioWorkspace>{children}</StudioWorkspace>;
}
