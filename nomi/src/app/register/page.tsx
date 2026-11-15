import { redirect } from "next/navigation";

import { AuthForm } from "@/src/components/Auth/AuthForm";
import { AuthLayout } from "@/src/components/Auth/AuthLayout";
import { getCurrentUser } from "@/src/lib/auth/auth";
import { getPostLoginDestination } from "@/src/lib/auth/get-post-login-destination";

export default async function RegisterPage() {
  const user = await getCurrentUser();

  if (user) {
    const destination = await getPostLoginDestination(Number(user.id));
    redirect(destination);
  }

  return (
    <AuthLayout>
      <AuthForm mode="register" />
    </AuthLayout>
  );
}
