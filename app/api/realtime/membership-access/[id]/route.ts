import { currentAccount, currentGuestAccount } from "../../../../../lib/auth";
import { InputError, portalAccountAllowed } from "../../../../../lib/db";

import { requestAccess } from "../../../../../lib/read-model";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const headers = { "Cache-Control": "private, no-store" };
  const denied = () => new Response(null, { status: 404, headers });
  const view = new URL(request.url).searchParams.get("view");
  if (view !== "guest" && view !== "account") return denied();

  const account = await (view === "guest" ? currentGuestAccount() : currentAccount());
  if (!account || (view === "account" && (account.must_change || !portalAccountAllowed(account)))) return denied();

  try {
    const {row} = await requestAccess(account,(await params).id);
    if (view === "guest" && (row.kind !== "membership" || row.account_id !== account.id)) return denied();
  } catch (error) {
    if (error instanceof InputError && error.status === 404) return denied();
    throw error;
  }

  return new Response(null, { status: 204, headers });
}
