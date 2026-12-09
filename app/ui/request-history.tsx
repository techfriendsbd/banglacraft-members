import { cashPaymentState, certificatePaymentState, documents, forms, legacyMembershipFields, legacyOriginFields, moneyLabel, titles } from "../../lib/catalog";
import type { requestDetails, RequestAuditEntry } from "../../lib/read-model";

const eventTime = new Intl.DateTimeFormat("en-GB",{dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Dhaka"});
const receiptDate = new Intl.DateTimeFormat("en-GB",{dateStyle:"medium",timeZone:"Asia/Dhaka"});
const roles: Record<string,string> = {
  operator:"Operator", reviewer:"Reviewer", approver:"Approver", admin:"Admin", vendor:"Vendor",
  guest:"Applicant", applicant:"Applicant", member:"Member", test:"Payment test", gateway:"SSLCommerz", system:"System",
};
const handoff: Record<string,string> = {operator:"reviewer",admin:"reviewer",vendor:"reviewer",reviewer:"approver"};
const nextSteps: Record<string,string> = {
  payment:"Awaiting payment", [certificatePaymentState]:"Awaiting payment before review", [cashPaymentState]:"In the Cash Incentive cart · Awaiting payment", operator:"Awaiting Operator verification", reviewer:"Awaiting review",
  approver:"Awaiting an Approver decision", issuing:"Certificate is being prepared", completed:"Request completed",
};

function money(amount:number|undefined) {
  return typeof amount === "number" && Number.isFinite(amount) ? `৳${moneyLabel(amount)}` : undefined;
}

type Details = Pick<Awaited<ReturnType<typeof requestDetails>>,"row"|"assets"|"timeline"|"payments">;

export function RequestHistory({details,staff}: {details:Details;staff:boolean}) {
  const { row,assets,timeline,payments } = details;
  const assetsById = new Map(assets.map(asset => [asset.id,asset]));
  const paymentsById = new Map(payments.map(payment => [payment.id,payment]));
  const labels = new Map([
    ...forms[row.kind].flatMap(section => section.fields),
    ...(row.kind==="membership" ? legacyMembershipFields : row.kind==="origin" ? legacyOriginFields : []),
  ].map(({key,label}) => [key,label.replace(/^\d+\.\s*/,"")]));
  labels.set("products","Product lines");
  labels.set("exports","Export records");
  labels.set("lines","Goods lines");

  function describe(entry:RequestAuditEntry): {title:string;context?:string} {
    const { action,role,detail } = entry;
    const destination = detail.toState && nextSteps[detail.toState];
    switch (action) {
      case "Document uploaded": {
        const asset = detail.asset ? assetsById.get(detail.asset) : undefined;
        const category = asset?.category ?? detail.category;
        const label = documents[row.kind]?.find(document => document.key===category)?.label ??
          (row.kind==="membership" && category==="application" ? "Application form" : undefined);
        return {title:action,context:[label,asset?.name ?? detail.name].filter(Boolean).join(" · ")};
      }
      case "Submitted":
        return {title:`${titles[row.kind]} ${detail.fromState==="corrections" ? "resubmitted" : "submitted"}`,context:destination};
      case "Forwarded": {
        const target = detail.toState ?? handoff[role];
        if (target==="reviewer") return {title:"Forwarded to Reviewer",context:row.kind==="membership" ? "Operator verification complete" : "Operator intake complete"};
        if (target==="approver") return {title:"Forwarded to Approver",context:"Review complete"};
        return {title:action,context:destination};
      }
      case "Payment verified":
      case "Test payment confirmed": {
        const payment = detail.payment ? paymentsById.get(detail.payment) : undefined;
        const next = destination || nextSteps[row.kind==="membership" ? "operator" : "issuing"];
        if (payment?.channel==="test") return {title:action,context:`Simulated payment confirmation · ${next}`};
        const amount = money(payment?.gateway_test_amount ?? payment?.amount);
        const method = payment?.channel==="cash" ? "Office cash" : payment?.channel==="online" ?
          (payment.cart && payment.gateway_test_amount!==null ? "SSLCommerz test checkout total" : "SSLCommerz") : undefined;
        return { title:action,context:[method,amount,next].filter(Boolean).join(" · ") };
      }
      case "Approved, payment requested":
        return {title:"Approved and awaiting payment",context:money(detail.amount)};
      case "Approved":
        return {title:action,context:destination};
      case "Cash receipt recorded": {
        const date = staff && detail.date && /^\d{4}-\d{2}-\d{2}$/.test(detail.date) ? receiptDate.format(new Date(detail.date)) : undefined;
        return {title:action,context:[money(detail.amount),staff ? detail.reference : undefined,date,"Awaiting Reviewer verification"].filter(Boolean).join(" · ")};
      }
      case "Cash receipt verified":
        return {title:action,context:"Awaiting Approver confirmation"};
      case "Full refund recorded":
        return {title:action,context:[money(detail.amount),staff ? detail.reference : undefined].filter(Boolean).join(" · ")};
      case "Request details edited": {
        const fields = Array.isArray(detail.fields) ? detail.fields.map(field => labels.get(field) ?? field.replace(/([a-z])([A-Z])/g,"$1 $2")) : [];
        return {title:action,context:fields.join(", ")};
      }
      default:
        return {title:action};
    }
  }

  return <>
    <h2>{staff ? "Audit history" : "Request timeline"}</h2>
    <ol className="timeline">{timeline.map(entry => {
      const { title,context } = describe(entry);
      const happened = new Date(entry.created_at);
      const role = !staff && ["admin","vendor"].includes(entry.role) ? "Back Office" : roles[entry.role];
      const by = [entry.actor,role].filter(Boolean).join(" · ");
      return <li key={entry.id}>
        <div className="timeline-meta"><time dateTime={happened.toISOString()} title="Bangladesh time">{eventTime.format(happened)}</time>
          {by && <small>{by}</small>}
        </div>
        <strong>{title}</strong>
        {context && <p className="timeline-context">{context}</p>}
        {entry.detail.note && <p>{entry.detail.note}</p>}
      </li>;
    })}</ol>
  </>;
}
