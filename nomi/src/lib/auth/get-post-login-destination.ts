import "server-only";

import { hasCompletedBuddySetup } from "@/src/lib/buddy/buddy-onboarding";

export async function getPostLoginDestination(userId: number): Promise<string> {
  const completed = await hasCompletedBuddySetup(userId);

  if (!completed) {
    return "/buddy/setup";
  }

  return "/dashboard";
}
