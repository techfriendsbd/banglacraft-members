import { fullDuesGateway, renewalLines } from "../../lib/membership-dues";
import { DuesBreakdown } from "./membership-dues";
import { nocGoodsColumns, readNocGoods } from "../../lib/noc-goods";
import { NocGoodsFields } from "./noc-goods-fields";
import Link from "next/link";
import { Download, ShieldCheck } from "lucide-react";
import { certificateName, certificateSigningProblem, certificateSigningReady } from "../../lib/certificates";
import {
  cardTestAmount, cashInvoiceFields, cashInvoiceSection, cashPaymentState, certificatePaymentState, documents, gatewayCertificateKinds, legacyMembershipFields, legacyOriginFields, membershipActivities, membershipActivityLabel, membershipExports,
  membershipProductionFields, membershipProducts, membershipSignatureLabel, moneyLabel, nocAttachmentApplication, requestSections, titles, type Field,
} from "../../lib/catalog";
import { hasRole, isoDate, reference, requestOpen, type Account, type PortalRequest } from "../../lib/db";
import { cashInvoiceMoney, cashInvoiceTotals, readCashInvoices } from "../../lib/cash-invoices";
import { displayFormDate } from "../../lib/field-validation";
import { cardTestRequest, checkoutMethod, liveTestCheckout, membershipSandboxAvailable, membershipSandboxVerification, type sandboxPaymentOutcome } from "../../lib/payments";
import { requestDetails } from "../../lib/read-model";
import { needsTwoSigners, uploadedSigningActive } from "../../lib/staff-signing";
import { stageFor } from "../../lib/workflow";
import { Status } from "./common";
import { ActionForm, CheckoutForm } from "./forms";
import { LiveRequestStatus } from "./live-request-status";
import { OfficePaymentDialog } from "./office-payment-dialog";
import { CheckField, FormField } from "./form-validation";
import { SupportingDocuments, type SupportingGroup } from "./attachment-viewer";
import { RequestHistory } from "./request-history";

export function dateLabel(value: string | Date) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("en-GB",{ dateStyle:"medium",timeZone:"Asia/Dhaka" }).format(new Date(value));
}
const committeeRecommendation = "(b) Recommendation of the membership subcommittee";
const presidentApproval = "(c) Approval of the President";

type SandboxOutcome = ReturnType<typeof sandboxPaymentOutcome> | "unverified";
const sandboxMessages = {
  failure:"SSLCommerz reported that the test payment failed.",
  cancel:"The SSLCommerz test payment was cancelled.",
  unverified:"This test payment could not be verified. Start a new SSLCommerz test checkout to try again.",
};
const membershipSteps = [
  {state:"operator",label:"Operator verification"},
  {state:"reviewer",label:"Reviewer"},
  {state:"approver",label:"Approval"},
];

function MembershipProgress({step,sandbox = false,risk = false}: {step:number;sandbox?:boolean;risk?:boolean}) {
  return <div className="stack">
    <h3>{sandbox ? "Sandbox review workflow" : "Membership review progress"}</h3>
    <dl className="fee-list">
      <div><dt>Payment verification</dt><dd>Complete</dd></div>
      {membershipSteps.map(({state,label},index)=><div key={state}><dt>{sandbox && state==="reviewer" ? "Review" : label}</dt>
        <dd aria-current={index===step ? "step" : undefined}>{index<step ? "Complete" : index===step ? risk ? "Risk check required" : "Current step" : "Pending"}</dd>
      </div>)}
    </dl>
  </div>;
}

async function MembershipPayment({ details,publicApplication,sandboxOutcome }: {
  details:Awaited<ReturnType<typeof requestDetails>>;publicApplication:boolean;sandboxOutcome?:SandboxOutcome;
}) {
  const {row,payments} = details;
  const method = checkoutMethod(row.id,row.kind);
  const review = payments.some(payment=>["recorded","reviewed","risk review"].includes(payment.stage));
  const checkout = payments.find(payment=>payment.active_online);
  const sandbox = publicApplication && membershipSandboxAvailable(row.id);
  const sandboxVerification = sandbox ? await membershipSandboxVerification(row.id) : undefined;
  const testAmount = checkout ? checkout.gateway_test_amount :
    (sandbox || (method === "sslcommerz" && cardTestRequest(row.id))) ? cardTestAmount(row.amount) : null;
  const hostedTest = liveTestCheckout();
  const testLabel = hostedTest ? "Live SSLCommerz test" : "Pre-handover card test";
  const checkoutAmount = `৳${moneyLabel(testAmount ?? row.amount)}`;
  const checkoutLabel = checkout ? "Resume online payment" : `Pay ${checkoutAmount} ${testAmount && !hostedTest ? "by card" : "online"}`;
  const amount = `৳${moneyLabel(row.amount)}`;
  return <section className="panel stack">
    <div className="payment-panel"><div><h2>Payment due</h2><p className="amount">{amount}</p></div>
      <p className="muted">Membership year ending June {row.year}</p></div>
    <p>Your application goes to review once payment is confirmed.</p>
    {testAmount && !review && <p className="muted">{sandbox ? "Sandbox card test" : testLabel} · {checkoutAmount}</p>}
    {review ? <p className="notice">Your payment is being verified. Check this page for updates.</p> :
      sandbox && !checkout ? <>
        {sandboxOutcome && sandboxOutcome!=="success" && <p className="notice" role="status">{sandboxMessages[sandboxOutcome]}</p>}
        {sandboxVerification && <>
          <p className="notice success">SSLCommerz verified the test payment. The test workflow is at Operator verification.</p>
          <MembershipProgress step={0} sandbox risk={sandboxVerification.risk_level===1}/>
        </>}
        <p className="muted">This opens the SSLCommerz sandbox. Use test payment details. The application stays at Awaiting Payment.</p>
        <ActionForm operation="application-sandbox-checkout" base={{id:row.id}} label="Pay with SSLCommerz (test)"/>
      </> : method && (!checkout || checkout.stage==="started") ? <CheckoutForm method={method} id={row.id} amount={row.amount}
        publicApplication={publicApplication} label={checkoutLabel}/> :
        checkout ? <p className="notice">An online payment is in progress. Refresh this page to check its status.</p> :
          <><button className="btn" type="button" disabled>Pay with SSLCommerz</button>
            <p className="muted">Online payment is currently unavailable for this application.</p></>}
    {!review && !checkout && !sandbox && <OfficePaymentDialog id={row.id} reference={reference(row.id)} publicApplication={publicApplication}/>}
  </section>;
}

async function CertificateCheckout({ details }: { details:Awaited<ReturnType<typeof requestDetails>> }) {
  const {row,payments} = details;
  const checkout = payments.find(payment => payment.active_online);
  if (checkout?.stage === "risk review") {
    return <p className="muted">Your payment is being reviewed. Check this request for updates.</p>;
  }
  if (checkout?.stage === "created") {
    return <p className="muted">An online payment is in progress.</p>;
  }
  const method = checkoutMethod(row.id,row.kind);
  if (!method || !await certificateSigningReady(row)) {
    return <p className="muted">Online payment is temporarily unavailable for this service. Contact the Secretariat for an update.</p>;
  }
  const testAmount = checkout ? checkout.gateway_test_amount : liveTestCheckout() ? cardTestAmount(row.amount) : null;
  return <CheckoutForm method={method} id={row.id} amount={row.amount} testAmount={testAmount}
    label={checkout ? "Resume SSLCommerz payment" : undefined}/>;
}

function DetailFields({ fields, data }: {fields:Field[]; data:PortalRequest["data"]}) {
  return <dl className="fee-list">
    {fields.filter(field=>data[field.key]!==undefined && data[field.key]!=="").map(field=>{
      const value = data[field.key];
      const display = typeof value==="boolean" ? value ? "Yes" : "No" : field.type==="date" ? displayFormDate(String(value)) : String(value);
      return <div key={field.key}><dt>{field.label}</dt><dd>{display}</dd></div>;
    })}
  </dl>;
}

function MembershipTable({ table, data }: {table:typeof membershipProducts; data:PortalRequest["data"]}) {
  const rows = data[table.key];
  return <div className="membership-record-table">
    <h4>{table.label}</h4>
    {Array.isArray(rows) && rows.length>0 ? <div className="table-scroll" tabIndex={0} role="region" aria-label={table.label}>
      <table><thead><tr>
        {table.key==="products" && <th scope="col">No.</th>}
        {table.fields.map(field=><th scope="col" key={field.key}>{field.label}</th>)}
      </tr></thead><tbody>
        {rows.map((row,index)=><tr key={index}>
          {table.key==="products" && <th scope="row">{index+1}</th>}
          {table.fields.map(field=><td key={field.key}>{row[field.key] || "—"}</td>)}
        </tr>)}
      </tbody></table>
    </div> : <p className="muted">—</p>}
  </div>;
}

async function MembershipIssuance({ row, account }: {row:PortalRequest;account:Account}) {
  const staff = account.kind === "staff";
  const signingProblem = await certificateSigningProblem(row);
  const canRetry = staff ? hasRole(account,"operator","approver") : account.kind !== "guest";
  return <div className="notice">
    <div role="status"><strong>Membership approved.</strong>{" "}
      {staff ? signingProblem || "The membership certificate is pending issuance."
        : "Your certificate is pending issuance. We’ll email your member ID and download instructions when it’s ready."}
    </div>
    {canRetry && !signingProblem &&
      <ActionForm operation="decision" base={{id:row.id,action:"retry"}} label="Retry issuance" secondary/>}
  </div>;
}

async function SigningReviewAction({ row }: {row:PortalRequest}) {
  if (!await uploadedSigningActive()) return null;
  return <ActionForm operation="decision" base={{id:row.id,action:"return-to-signing-review"}} label="Return for signing review"
    confirmation="Return this application to the Reviewer to record a new signing decision?" secondary/>;
}

export function CorrectionNotice({ details, editHref }: {
  details:Awaited<ReturnType<typeof requestDetails>>;editHref?:string;
}) {
  const {row,timeline} = details;
  if (row.state!=="corrections") return null;
  const note = timeline.find(entry => entry.action==="Corrections requested")?.detail.note;
  // Older Cash Incentive decisions by restricted approvers kept only a generic audit entry.
  const hasReason = note && !(row.kind==="cash-incentive" && note==="Decision recorded by Approver.");
  return <section className="notice stack correction-notice" aria-labelledby="correction-notice-title">
    <h2 id="correction-notice-title">Corrections requested</h2>
    <p className="pre-line">{hasReason ? note : "Contact the Secretariat for the reason your request was returned."}</p>
    {editHref && <Link className="btn" href={editHref}>Make corrections</Link>}
  </section>;
}

function CashInvoiceRecord({data}: {data:PortalRequest["data"]}) {
  const rows = readCashInvoices(data);
  if (!rows.length) return <p className="muted">No invoices entered.</p>;
  const totals = cashInvoiceTotals(rows);
  return <>
    <div className="table-scroll" role="region" aria-label="Submitted invoice rows" tabIndex={0}>
      <table className="cash-record-table">
        <thead><tr>{cashInvoiceFields.map(field=><th key={field.key} scope="col">{field.label}</th>)}</tr></thead>
        <tbody>{rows.map((row,index)=><tr key={index}>
          <th scope="row">{row.invoice || "—"}</th>
          {cashInvoiceFields.slice(1).map(({key,type})=><td key={key}>
            {row[key] ? type==="date" ? displayFormDate(row[key]) : row[key] : "—"}
          </td>)}
        </tr>)}</tbody>
      </table>
    </div>
    <p className="cash-invoice-totals">
      <strong>{totals.count} {totals.count===1 ? "invoice" : "invoices"}</strong>
      {totals.quantity && <span>Quantity {totals.quantity}{!totals.completeQuantity && " (partial)"}</span>}
      <span>Invoice total USD {cashInvoiceMoney(totals.invoiceCents)}</span>
      <span>EXP total USD {cashInvoiceMoney(totals.expCents)}</span>
    </p>
  </>;
}

export function RecordView({ details, account, sandboxOutcome }: {
  details:Awaited<ReturnType<typeof requestDetails>>;account:Account;sandboxOutcome?:SandboxOutcome;
}) {
  const { row,assets,timeline,payments,certificate,limited } = details;
  const staff = account.kind==="staff";
  const publicApplication = account.kind==="guest";
  const requestPath = publicApplication ? "/portal/application" : "/portal/request";
  const cashIncentive = row.kind==="cash-incentive";
  const paymentDue = ["payment",cashPaymentState,certificatePaymentState].includes(row.state);
  const letter = row.kind==="letter";
  const noc = row.kind==="noc";
  const nocGoods = noc ? readNocGoods(row.summary.nocGoods) : [];
  const gatewayCertificate = gatewayCertificateKinds.includes(row.kind);
  const membership = row.kind==="membership";
  const supportingGroups: SupportingGroup[] = cashIncentive ? [
    ...(row.signature ? [{ files:[{ name:"Cash Incentive review PDF",mime:"application/pdf",href:`/api/files/${row.id}?type=preview` }] }] : []),
    ...documents[row.kind].map(doc => ({
      label:doc.label,
      files:assets.filter(asset => asset.category===doc.key).map(asset => ({...asset,href:`/api/files/${asset.id}`})),
    })),
  ].filter(group => group.files.length>0) : assets.length ? [{files:assets.map(asset => ({
    name:asset.name,mime:asset.mime,href:`/api/files/${asset.id}${publicApplication ? "?application=1" : ""}`,
    label:membership && asset.category==="application" ? "Application form" :
      membership && asset.category==="signature" ? membershipSignatureLabel : documents[row.kind]?.find(doc=>doc.key===asset.category)?.label,
  }))}] : [];
  const earlierFields = membership ? legacyMembershipFields : row.kind==="origin" ? legacyOriginFields : [];
  const photo = membership ? assets.findLast(asset=>asset.category==="photo" && asset.mime.startsWith("image/")) : undefined;
  const selectedActivities = membershipActivities.filter(field=>row.data[field.key]===true).map(field=>field.label);
  const lastSubmission = timeline.findIndex(entry=>entry.action==="Submitted" || entry.action==="Corrections requested");
  const enquirySent = row.kind==="enquiry" && !staff && timeline[lastSubmission]?.detail.enquirySent;
  const currentDecisions = lastSubmission<0 ? timeline : timeline.slice(0,lastSubmission);
  const committee = currentDecisions.find(entry=>entry.role==="reviewer" && entry.action==="Forwarded");
  const president = currentDecisions.find(entry=>entry.role==="approver" && ["Approved","Declined"].includes(entry.action));
  const fullDues = row.kind==="renewal" && Array.isArray(row.data.dues);
  const checkout = checkoutMethod(row.id,row.kind);
  const method = fullDues && checkout==="sslcommerz" && !fullDuesGateway() ? null : checkout;
  const renewalCheckout = row.kind === "renewal" ? payments.find(payment=>payment.active_online) : undefined;
  const renewalTestAmount = renewalCheckout ? renewalCheckout.gateway_test_amount :
    !fullDues && row.kind==="renewal" && method==="sslcommerz" && liveTestCheckout() ? cardTestAmount(row.amount) : null;
  const allowed = stageFor(account,row);
  const memberEdit = !staff && (!membership || publicApplication || account.kind==="applicant") &&
    requestOpen(row.kind) && ["draft","corrections"].includes(row.state);
  const editHref = memberEdit ? `${requestPath}/${row.id}/edit` : undefined;
  const membershipPayment = membership && !staff && row.state==="payment";
  const applicantMembership = membership && (publicApplication || account.kind==="applicant");
  const paidMembership = membership && !staff && payments.some(payment=>payment.stage==="credited");
  const membershipReview = row.state==="issuing" || row.state==="issued" ? membershipSteps.length :
    membershipSteps.findIndex(step=>step.state===row.state);
  const recordCash = staff && row.kind!=="dues-settlement" && !gatewayCertificate && hasRole(account,"operator") && !limited && row.state==="payment" &&
    !payments.some(p=>["recorded","reviewed","risk review","credited"].includes(p.stage) || ((cashIncentive || membership) && p.active_online));
  return <><Link href={publicApplication ? "/membership" : staff ? "/portal/office" : "/portal/requests"} className="text-link">{publicApplication ? "Become a member" : staff ? "All work items" : "All requests"}</Link>
    <div className="workspace-title"><div><p className="eyebrow">{reference(row.id)}</p><h1>{titles[row.kind]}</h1></div>
      <div className="actions"><Status value={row.state} kind={row.kind}/>{cashIncentive && !staff && !paymentDue &&
        <Link className="btn btn-outline" href="/portal/cart">View Cash Incentive cart</Link>}</div></div>
    {enquirySent && <p className="notice" role="status">Your enquiry was sent to the Secretariat.</p>}
    {applicantMembership && <span className="visually-hidden" role="status">{paidMembership && row.state==="reviewer" ? "Operator verification complete. Reviewer is the current step." : ""}</span>}
    <LiveRequestStatus id={row.id} state={row.state} guest={publicApplication}/>
    {!staff && <CorrectionNotice details={details} editHref={editHref}/>}
    {certificate && <article className="notice success"><ShieldCheck size={22}/><div><strong>Certificate ready to download</strong><p><a className="text-link" href={`/api/files/${certificate.id}?type=certificate`}><Download size={17}/>Download {certificateName(certificate.kind)}</a></p></div></article>}
    {row.state==="issuing" && (membership ? <MembershipIssuance row={row} account={account}/> : <div className="notice">Approval is recorded. The certificate will appear here when it is ready.
      {!publicApplication && (!staff || hasRole(account,"operator","approver")) && <ActionForm operation="decision" base={{id:row.id,action:"retry"}} label="Retry issuance" secondary/>}</div>)}
    {publicApplication && row.state!=="draft" && row.state!=="corrections" && <p className="notice">{membershipPayment ? "Application details saved. Use this browser to return to payment and check your status." :
      "Application received. Keep your reference and use this browser to check its status."}</p>}
    {membershipPayment && <MembershipPayment details={details} publicApplication={publicApplication} sandboxOutcome={sandboxOutcome}/>}
    {paidMembership && membershipReview>=0 && <section className="panel"><MembershipProgress step={membershipReview}/></section>}
    {paymentDue && !membershipPayment && <div className="panel payment-panel"><div><h2>Payment due</h2><p className="amount">৳{moneyLabel(row.amount)}</p>
      {row.kind==="renewal" && <p className="muted">Membership year ending June {row.year}</p>}
      {gatewayCertificate && <p className="muted">{row.state===certificatePaymentState ? "Once SSLCommerz verifies your payment, the Back Office can review your request." : "The signed PDF will be available after SSLCommerz payment is verified."}</p>}</div>
      {!staff && requestOpen(row.kind) && (gatewayCertificate ? <CertificateCheckout details={details}/> :
        cashIncentive ? <Link className="btn" href="/portal/cart">View Cash Incentive cart</Link> : method ?
        <CheckoutForm method={method} id={row.id} amount={row.amount} publicApplication={publicApplication} testAmount={renewalTestAmount}
          label={renewalCheckout?.stage === "started" ? "Resume SSLCommerz payment" : undefined}/> : <p className="muted">Contact the Secretariat to pay at the Banglacraft office.</p>)}</div>}
    {(row.summary.fob || limited) && <section className="panel"><h2>Approval summary</h2><dl className="fee-list">
      <div><dt>Request reference</dt><dd>{reference(row.id)}</dd></div>
      <div><dt>Verified net FOB</dt><dd>{row.summary.fob ? `USD ${moneyLabel(Number(row.summary.fob))}` : "—"}</dd></div>
      <div><dt>Service charge</dt><dd>৳{moneyLabel(row.amount)}</dd></div>
      <div><dt>Review outcome</dt><dd>{row.summary.review || "Pending review"}</dd></div></dl></section>}
    {row.kind==="renewal" && row.state==="payment" && !staff &&
      !payments.some(p=>p.active_online || ["recorded","reviewed"].includes(p.stage)) &&
      <ActionForm operation="cancel-renewal" base={{id:row.id}} label="Cancel unpaid renewal" secondary
        confirmation="Cancel this unpaid renewal? The dues will remain on your balance."/>}
    {editHref && row.state==="draft" && <div className="notice"><Link className="btn" href={editHref}>Continue draft</Link></div>}
    {allowed && <section className="panel decision-panel"><div className="section-heading"><div><h2>Review and decide</h2><p>Current stage · {row.state}</p></div>
      {!limited && row.state!=="approver" && <Link className="btn btn-outline" href={`/portal/request/${row.id}/edit`}>Edit request details</Link>}</div>
      {row.state==="approver" && needsTwoSigners(row.kind) && <SigningReviewAction row={row}/>}
      {row.state==="approver" && nocGoods.length>0 && <div className="table-scroll"><table><caption>Reviewed goods table</caption><thead><tr>{nocGoodsColumns.map(({key,label})=><th key={key} scope="col">{label}</th>)}</tr></thead>
            <tbody>{nocGoods.map((row,index)=><tr key={index}>{nocGoodsColumns.map(({key})=><td key={key}>{row[key]}</td>)}</tr>)}</tbody></table></div>}
      <ActionForm operation="decision" base={{id:row.id,action:"advance"}} label={row.state==="approver" ? "Approve" : row.state==="operator" ? "Send to Reviewer" : "Send to Approver"}>
        {row.kind==="cash-incentive" && row.state==="operator" && <FormField label="Verified net FOB (USD)" required name="fob" inputMode="decimal" defaultValue={String(row.summary.fob || row.data.fob || "")}/>}
        {row.guest_application && row.state==="approver" && <CheckField name="confirmEmail" required>
          I confirmed the registered email address with the applicant.</CheckField>}
        {membership && ["reviewer","approver"].includes(row.state) && <FormField label={<>{row.state==="reviewer" ? committeeRecommendation : presidentApproval}<small>Office note · Optional</small></>}
          as="textarea" name="note" rows={3} maxLength={2000}/>}
        {row.kind==="letter" && row.state!=="approver" && <>
          <FormField label="Reference number" name="reference" required defaultValue={String(row.summary.reference || "")}/>
          <FormField label="English letter draft" as="textarea" rows={6} name="prose" maxLength={6000} defaultValue={String(row.summary.prose || "")} key={String(row.summary.prose || "")} required/></>}
        {noc && row.state!=="approver" && <>
          <FormField label="NOC purpose" name="nocPurpose" maxLength={160} required defaultValue={String(row.summary.nocPurpose || "")} key={String(row.summary.nocPurpose || "")}/>
          <FormField label="English NOC draft" as="textarea" rows={7} name="prose" maxLength={4000} required defaultValue={String(row.summary.prose || "")} key={String(row.summary.prose || "")}/>
          {row.data.nocMode === nocAttachmentApplication && <NocGoodsFields key={String(row.summary.nocGoods || "")} initial={nocGoods}/>}
        </>}
      </ActionForm>
      {row.kind==="letter" && row.state!=="approver" && process.env.OLLAMA_URL && <ActionForm operation="decision" base={{id:row.id,action:"draft-letter"}} label="Generate draft with Ollama" secondary/>}
      {noc && row.state!=="approver" && process.env.NOC_OLLAMA_URL && <ActionForm operation="decision" base={{id:row.id,action:"draft-noc"}} label="Read attachments and draft with Ollama" secondary/>}
      <details className="decision-options"><summary>Request corrections</summary><ActionForm operation="decision" label="Send correction request" base={{id:row.id,action:"correct"}} secondary>
        <FormField label={<>Reason <small>Shared with the applicant by email and in the portal</small></>} as="textarea" name="note" maxLength={2000} rows={3} required/></ActionForm></details>
      {row.state==="approver" && <details className="decision-options"><summary>Decline request</summary><ActionForm operation="decision" label="Decline request" base={{id:row.id,action:"decline"}} secondary>
        <FormField label="Reason" as="textarea" name="note" maxLength={2000} rows={3} required/></ActionForm></details>}
    </section>}
    {recordCash && <section className="panel"><h2>Record office cash</h2><ActionForm operation="cash" base={{id:row.id,action:"record",expectedAmount:row.amount}} label="Send receipt for review">
      <div className="fields"><FormField label="Receipt reference" name="reference" required/><FormField label="Amount received (BDT)" inputMode="numeric" name="amount" defaultValue={row.amount} required/>
      <FormField label="Receipt date" name="date" type="date" max={isoDate()} defaultValue={isoDate()} required/></div>
    </ActionForm></section>}
    {payments.length>0 && <section className="panel"><h2>Payments</h2><div className="stack">{payments.map(p=><div className="payment-row" key={p.id}>
      <div><strong>{p.channel==="cash" ? "Office cash" : p.channel==="test" ? "Test payment" : p.gateway_test_amount ? "Test checkout total" : "Online payment"} · ৳{moneyLabel(p.gateway_test_amount ?? p.amount)}</strong><p className="muted">{p.stage}{p.reference && ` · ${p.reference}`}{p.receipt_date && ` · ${dateLabel(p.receipt_date)}`}</p>
        {!staff && cashIncentive && p.channel!=="cash" && <Link className="text-link" href={`/portal/cart/payment/${p.id}`}>View checkout</Link>}</div>
      {row.state==="payment" && !limited && p.stage==="recorded" && hasRole(account,"reviewer") && <ActionForm operation="cash" base={{id:row.id,payment:p.id,action:"review"}} label="Verify receipt" secondary/>}
      {row.state==="payment" && p.stage==="reviewed" && hasRole(account,"approver") && <ActionForm operation="cash" base={{id:row.id,payment:p.id,action:"confirm"}} label="Confirm receipt"/>}
      {paymentDue && p.stage==="risk review" && hasRole(account,"approver") && <ActionForm operation="cash" base={{id:row.id,payment:p.id,action:"clear-risk"}} label="Confirm customer verification"><FormField label="Customer verification evidence" as="textarea" name="note" required minLength={10}/></ActionForm>}
      {p.stage==="refund due" && hasRole(account,"approver") && <ActionForm operation="cash" base={{id:row.id,payment:p.id,action:"refund"}} label="Record completed refund">
        <FormField label="Refund receipt reference" name="reference" required/></ActionForm>}
    </div>)}</div></section>}
    {!limited && <div className={`content-grid record-grid${membership ? " membership-record" : cashIncentive ? " cash-record" : ""}`}>
      <section className="panel"><h2>Submitted details</h2>
        {photo && <figure className="membership-record-photo">
          <img src={`/api/files/${photo.id}?inline=1${publicApplication ? "&application=1" : ""}`} alt="Representative’s passport-size photograph"/>
          <figcaption>Passport-size photograph</figcaption>
        </figure>}
        {requestSections(row.kind,row.data.nocMode).map(section=><div key={section.title} className="record-section"><h3>{section.title}</h3>
          {section===cashInvoiceSection ? <CashInvoiceRecord data={row.data}/> : membership && section.fields===membershipProductionFields ? <>
            <MembershipTable table={membershipProducts} data={row.data}/>
            {row.data.manufacturer && <DetailFields fields={section.fields} data={row.data}/>}
            <MembershipTable table={membershipExports} data={row.data}/>
          </> : <DetailFields fields={membership ? section.fields.filter(field=>!membershipActivities.includes(field)) : section.fields} data={row.data}/>}
          {membership && section.fields.includes(membershipActivities[0]) && selectedActivities.length>0 &&
            <dl className="fee-list"><div><dt>{membershipActivityLabel}</dt><dd>{selectedActivities.join(", ")}</dd></div></dl>}
        </div>)}
        {earlierFields.some(field=>Object.hasOwn(row.data,field.key)) &&
          <div className="record-section"><h3>Earlier application details</h3><DetailFields fields={earlierFields} data={row.data}/></div>}
        {Array.isArray(row.data.lines) && <><h3>Goods lines</h3><ul>{row.data.lines.map((line,index)=><li key={index}>{[line.description,line.hs,line.quantity,line.unit,line.unitValue].join(" · ")}</li>)}</ul>{row.data.rounding && <div className="notice">Goods line total {String(row.data.rounding)} differs from the invoice total.</div>}</>}
        {staff && letter && row.summary.prose && <><h3>Letter draft · {row.summary.reference}</h3><p className="pre-line">{row.summary.prose}</p></>}
        {staff && noc && row.summary.prose && <><h3>{row.summary.nocPurpose}</h3><p className="pre-line">{row.summary.prose}</p>
</>}
        {row.kind==="renewal" && <DuesBreakdown lines={renewalLines(row)}/>}
        {supportingGroups.length>0 && <><h3>Supporting documents</h3><SupportingDocuments groups={supportingGroups}/></>}
      </section>
      <section className="panel">
        {staff && membership && <div className="record-section"><h2>For office use only</h2><dl className="fee-list">
          <div><dt>{committeeRecommendation}</dt><dd>{committee ? committee.detail?.note || "Forwarded by Reviewer" : "Pending"}</dd></div>
          <div><dt>{presidentApproval}</dt><dd>{president ? president.detail?.note || president.action : "Pending"}</dd></div>
        </dl></div>}
        <RequestHistory details={details} staff={staff}/>
      </section>
    </div>}
  </>;
}
