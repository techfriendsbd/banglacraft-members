import { currentAccount, currentGuestAccount } from "../../../../../lib/auth";
import { idString, InputError, portalAccountAllowed, query } from "../../../../../lib/db";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const headers = { "Cache-Control": "private, no-store" };
  const denied = () => new Response(null, { status: 404, headers });
  const view = new URL(request.url).searchParams.get("view");
  if (view !== "guest" && view !== "account") return denied();

  let id: string;
  try {
    id = idString((await params).id);
  } catch (error) {
    if (error instanceof InputError) return denied();
    throw error;
  }

  const account = await (view === "guest" ? currentGuestAccount() : currentAccount());
  if (!account || (view === "account" &&
      (account.kind !== "applicant" || account.must_change || !portalAccountAllowed(account)))) return denied();

  const [membership] = await query("select id from requests where id=$1 and account_id=$2 and kind='membership'", [id,account.id]);
  return membership ? new Response(null, { status: 204, headers }) : denied();
}
