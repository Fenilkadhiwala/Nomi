import { redirect } from "next/navigation";

import { getCurrentUser } from "@/src/lib/auth/auth";

import { hasCompletedBuddySetup } from "@/src/lib/buddy/buddy-onboarding";
import { DashboardShell } from "@/src/components/Dashboard/DashboardShell";

export default async function DashboardPage() {
  // Check whether the user is logged in.
  const user = await getCurrentUser();

  if (!user) {
    redirect("/login");
  }

  // Check whether the user has selected their Buddy.
  const buddySetupCompleted = await hasCompletedBuddySetup(Number(user.id));

  if (!buddySetupCompleted) {
    redirect("/buddy/setup");
  }

  // User is authenticated and has completed Buddy setup.
  return <DashboardShell />;
}
