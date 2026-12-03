import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import ChangePasswordForm from "./change-password-form";

export const dynamic = "force-dynamic";

// Parolni almashtirish: vaqtinchalik parol bilan kirganda majburiy,
// boshqa paytda ixtiyoriy (yon menyudan emas, profil orqali)
export default async function ChangePasswordPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  return <ChangePasswordForm name={session.name} forced={!!session.mustChangePassword} />;
}
