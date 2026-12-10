import { redirect } from "next/navigation";

export default function OrderRequestsRedirectPage() {
  redirect("/persetujuan?tab=withdraw");
}
