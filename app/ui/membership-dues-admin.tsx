import Link from "next/link";
import { moneyLabel } from "../../lib/catalog";
import { hasRole, type Account } from "../../lib/db";
import { duesChangeLabels, duesChanges } from "../../lib/membership-dues-approval";
import type { membershipBalance } from "../../lib/membership-dues";
import { DuesBreakdown } from "./membership-dues";
import { ActionForm } from "./forms";
import { CheckField, FormField } from "./form-validation";

const states: Record<string,string> = {
  review:"Awaiting review",approval:"Awaiting approval",approved:"Approved",rejected:"Rejected",revoked:"Revoked",
};

export async function MembershipDuesAdmin({account,serial,balance}: {
  account:Account;serial:string;balance:NonNullable<Awaited<ReturnType<typeof membershipBalance>>>;
}) {
  if (!hasRole(account,"operator","reviewer","approver","admin")) return null;
  const changes = await duesChanges(balance.member.company_id);
  const kinds = (Object.keys(duesChangeLabels) as (keyof typeof duesChangeLabels)[]).filter(kind=>{
    if (kind==="activate") return balance.member.status!=="active";
    if (kind==="deactivate") return balance.member.status!=="inactive";
    if (kind==="receipt" || kind==="waiver") return balance.total>0;
    if (kind==="settlement") return balance.member.status==="inactive";
    return true;
  });
  return <section className="panel stack"><h2>Membership dues</h2>
    <p>Confirmed amount due <strong>৳{moneyLabel(balance.total)}</strong></p>
    <DuesBreakdown lines={balance.lines}/>
    <p className="muted">{balance.reconciled ? "Opening reconciliation recorded." : "Historical balance has not been reconciled."}</p>
    {hasRole(account,"operator") && kinds.map(kind=><details className="decision-options" key={kind}>
      <summary>{duesChangeLabels[kind]}</summary>
      <ActionForm operation="dues-proposal" base={{serial,kind}} label="Send for review">
        <FormField label="Reason" name="reason" as="textarea" rows={3} maxLength={2000} required/>
        {(kind==="opening" || kind==="receipt") && <FormField label={kind==="opening" ? "Ledger or evidence reference" : "Receipt reference"} name="reference" maxLength={120} required/>}
        {kind==="opening" && <FormField label={<>Verified entries <small>Enter a June year and amount per line. A negative amount records a credit for that term. Leave blank to confirm zero opening dues.</small></>}
          name="lines" as="textarea" rows={4} maxLength={1200} placeholder={"2026 2500\n2028 -5000"}/>}
        {kind==="receipt" && <FormField label="Receipt date" name="date" type="date" required/>}
        {kind==="settlement" && <>
          <FormField name="amount" label="Approved settlement proposed (BDT)" inputMode="numeric" required/>
          <FormField name="year" label={<>June year for additional dues <small>Required only if the settlement exceeds confirmed dues. Payment is applied to the oldest dues first.</small></>}
            inputMode="numeric" maxLength={4}/>
          <CheckField name="waive">Waive the remaining confirmed dues after payment</CheckField>
        </>}
      </ActionForm>
    </details>)}
    {changes.length>0 && <div className="stack"><h3>Approval history</h3>{changes.map(change=>{
      const action = change.state==="review" && hasRole(account,"reviewer") && account.id!==change.operator_id ? "review" :
        change.state==="approval" && hasRole(account,"approver") && ![change.operator_id,change.reviewer_id].includes(account.id) ? "approve" : undefined;
      const manage = change.kind==="settlement" && change.state==="approved" && !change.paid &&
        hasRole(account,"approver") && ![change.operator_id,change.reviewer_id].includes(account.id);
      return <details key={change.id} className="decision-options"><summary>{duesChangeLabels[change.kind]} · {states[change.state]}</summary>
        <p className="pre-line">{change.details.reason}</p>
        <p>Balance at submission ৳{moneyLabel(change.snapshot.lines.reduce((sum,line)=>sum+line.amount,0))}</p>
        <DuesBreakdown lines={change.snapshot.lines}/>
        {change.details.reference && <p>Reference {change.details.reference}{change.details.date && ` · ${change.details.date}`}</p>}
        {change.details.lines && <DuesBreakdown lines={change.details.lines}/>}
        {change.details.amount && <p>Settlement ৳{moneyLabel(change.details.amount)}{change.details.year && ` · Additional dues through June ${change.details.year}`}
          {change.details.waive && " · Waive the remaining confirmed dues after payment"}</p>}
        {change.request_id && <p><Link href={`/portal/request/${change.request_id}`}>View settlement payment</Link>
          {change.email_state && ` · Email ${change.email_state}`}{change.paid && " · Paid"}</p>}
        {action && <>
          <ActionForm operation="dues-decision" base={{id:change.id,action}} label={action==="review" ? "Forward to Approver" : "Approve change"}/>
          <ActionForm operation="dues-decision" base={{id:change.id,action:"reject"}} label="Reject change" secondary>
            <FormField name="note" label="Reason for rejection" maxLength={2000} required/>
          </ActionForm>
        </>}
        {manage && <>
          <ActionForm operation="dues-decision" base={{id:change.id,action:"resend"}} label="Send replacement link" secondary/>
          <ActionForm operation="dues-decision" base={{id:change.id,action:"revoke"}} label="Revoke link" secondary>
            <FormField name="note" label="Reason for revocation" maxLength={2000} required/>
          </ActionForm>
        </>}
      </details>;
    })}</div>}
  </section>;
}
