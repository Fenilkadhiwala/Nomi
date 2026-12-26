export function resetPasswordError(password: string, confirmation: string) {
  if (!password) return "Enter a new password.";
  if (password.length < 12) {
    const remaining = 12 - password.length;
    return `Add ${remaining} more character${remaining === 1 ? "" : "s"} to reach 12.`;
  }
  if (password.length > 128) return "Use no more than 128 characters.";
  if (!confirmation) return "Enter your new password again to confirm it.";
  if (password !== confirmation)
    return "Passwords don’t match. Check capitalization and spaces.";
  return "";
}
