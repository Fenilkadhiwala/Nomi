import { Box } from "@mantine/core";
import { redirect } from "next/navigation";

import { getCurrentUser } from "@/src/lib/auth/auth";
import { Header } from "@/src/components/CommonComponents/Header";
import { BuddyPlayground } from "@/src/components/Buddy/BuddyPlayground";

export default async function BuddyPage() {
  const user = await getCurrentUser();

  if (!user) {
    redirect("/login");
  }

  return (
    <Box mih="100dvh" bg="#FFFFFF">
      <Header user={user} />

      <Box
        maw={1100}
        mx="auto"
        px={{ base: 20, sm: 48 }}
        pb={64}
        pt={{ base: 16, sm: 28 }}
      >
        <BuddyPlayground />
      </Box>
    </Box>
  );
}
