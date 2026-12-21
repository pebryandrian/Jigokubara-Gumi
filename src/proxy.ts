import type { NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";

export async function proxy(request: NextRequest) {
  return updateSession(request);
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|images/|icons/|docs/|sw\\.js|manifest\\.webmanifest|api/|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|txt|xml|pdf|js|webmanifest)$).*)",
  ],
};