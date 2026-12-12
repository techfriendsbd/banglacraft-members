import { moneyLabel } from "../../../lib/catalog";
import { settlementFromToken } from "../../../lib/membership-dues-approval";
import { ActionForm } from "../../ui/forms";
import { PublicFrame } from "../../ui/public";

export const dynamic = "force-dynamic";
export const metadata = { title:"Membership dues settlement",robots:{index:false,follow:false},referrer:"no-referrer" as const };

export default async function DuesSettlement({params}: {params:Promise<{path?:string[]}>}) {
  const {path} = await params;
  const token = path?.length===1 ? path[0] : "";
  const settlement = await settlementFromToken(token);
  return <PublicFrame><div className="site-width page-body"><section className="panel stack">
    <h1>Membership dues settlement</h1>
    {settlement?.state==="payment" ? <>
      <p>Approved payment <strong>৳{moneyLabel(settlement.amount)}</strong></p>
      <p>This link expires on {settlement.expires}. Payment clears the approved amount. Membership activation follows a separate approval.</p>
      <ActionForm operation="settlement-checkout" label="Continue to SSLCommerz" base={{token}}/>
    </> : <p>{settlement?.state==="completed" ? "The approved payment was verified." : token
      ? "This settlement link is unavailable. Contact the Secretariat for help."
      : "Reopen the settlement link in your email to see whether payment was verified."}</p>}
  </section></div></PublicFrame>;
}
