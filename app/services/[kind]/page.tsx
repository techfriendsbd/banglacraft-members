import Link from "next/link";
import { notFound } from "next/navigation";
import { documents, forms, gatewayCertificateFees, prepaidCertificateFees, moneyLabel, services } from "../../../lib/catalog";
import { requestOpen } from "../../../lib/db";
import { ServiceIcon, T } from "../../ui/common";
import { PublicFrame } from "../../ui/public";
export const dynamic = "force-dynamic";
export default async function ServicePage({ params }: {params:Promise<{kind:string}>}) {
  const { kind } = await params;
  const item = services.find(service => service.key === kind);
  if (!item) notFound();
  const fee = gatewayCertificateFees.get(kind);
  return <PublicFrame><div className="site-width page-body">
    <Link className="text-link" href="/#services"><T en="All member services" bn="সব সদস্যসেবা"/></Link>
    <div className="detail-title"><span className="service-icon"><ServiceIcon name={item.icon}/></span><h1><T en={item.name} bn={item.bn}/></h1></div>
    <p className="lead">{item.description}</p>
    <div className="content-grid"><section className="panel"><h2>What you’ll need</h2>
    {kind==="noc" ? <p>Upload a signed request letter explaining what you need the NOC for, along with supporting documents. For a bonded import, include the commercial invoice, packing list, and air waybill.</p> :
      <><ul className="checklist">{forms[kind].map(section=><li key={section.title}>{section.title}</li>)}</ul>
      {documents[kind]?.length ? <><h3>Supporting documents</h3><ul className="checklist">{documents[kind].map(doc=><li key={doc.key}>{doc.label}</li>)}</ul></> : null}</>}</section>
    <aside className="panel"><h2>Before you start</h2><p>Sign in with an active Banglacraft membership and keep your annual dues current.</p>
      {kind === "cash-incentive" && <p>The portal uses your authorized signature on file. You can add or replace it through Update Profile. Add each application to the Cash Incentive cart. The portal calculates a charge for each application from its declared net FOB. Pay the cart total to send the selected applications to Banglacraft for review.</p>}
      {fee && <p>The service fee is ৳{moneyLabel(fee)}. {prepaidCertificateFees.has(kind) ? "After submitting the form, pay through SSLCommerz to send your request to the Back Office for review. Download the signed PDF once your request is approved." : "Pay through SSLCommerz after approval to download the signed PDF."}</p>}
      {requestOpen(kind) ? <Link className="btn" href={`/portal/new/${kind}`}>Sign in to request</Link> :
        <p className="notice">Online requests for this service are currently unavailable.</p>}</aside></div>
  </div></PublicFrame>;
}
