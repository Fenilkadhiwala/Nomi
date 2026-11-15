import { redirect } from "next/navigation";

import { getCurrentUser } from "@/src/lib/auth/auth";
import { hasCompletedBuddySetup } from "@/src/lib/buddy/buddy-onboarding";
import { BuddyPlayground } from "@/src/components/Buddy/BuddyPlayground";

interface BuddySetupPageProps {
  searchParams: Promise<{
    next?: string;
  }>;
}

function safeDestination(value?: string): string {
  if (value && /^\/invite\/[a-f0-9]{64}$/i.test(value)) {
    return value;
  }

  return "/dashboard";
}

export default async function BuddySetupPage({
  searchParams,
}: BuddySetupPageProps) {
  const user = await getCurrentUser();

  if (!user) {
    redirect("/login");
  }

  const { next } = await searchParams;
  const destination = safeDestination(next);

  const completed = await hasCompletedBuddySetup(Number(user.id));

  if (completed) {
    redirect(destination);
  }

  return (
    <main
      style={{
        minHeight: "100vh",
        background: "#FFFFFF",
        padding: "48px 20px",
      }}
    >
      <div
        style={{
          maxWidth: 1080,
          margin: "0 auto",
        }}
      >
        <BuddyPlayground setupMode setupDestination={destination} />
      </div>
    </main>
  );
}
