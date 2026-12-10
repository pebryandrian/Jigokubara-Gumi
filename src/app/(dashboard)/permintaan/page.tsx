import { redirect } from "next/navigation";

export default function PermintaanRedirectPage() {
  redirect("/persetujuan?tab=withdraw");
}
