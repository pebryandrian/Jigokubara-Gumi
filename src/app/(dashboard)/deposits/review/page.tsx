import { redirect } from "next/navigation";

export default function DepositReviewRedirectPage() {
  redirect("/persetujuan?tab=setoran");
}
