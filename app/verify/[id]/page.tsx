import Link from "next/link";
import { BadgeCheck } from "lucide-react";
import { isoDate, query } from "../../../lib/db";
import { PublicFrame } from "../../ui/public";
export const dynamic = "force-dynamic";
export const metadata = { title:"Certificate verification result", robots:{ index:false,follow:false } };
export default async function CertificateVerification({ params }: {params:Promise<{id:string}>}) {
  const { id } = await params;
  const [row] = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(id) ?
    await query("select company_name,serial,issued_on::text,expires_on::text from certificates where id=$1 and kind in ('membership','renewal')",[id]) : [];
  return <PublicFrame><div className="site-width page-body narrow"><p className="eyebrow"><BadgeCheck size={19}/>Certificate verification</p>
    <h1>{row ? "Membership certificate" : "Certificate unavailable"}</h1>
    <div className="panel">{row ? <><span className={`status ${row.expires_on>=isoDate() ? "status-issued" : "status-declined"}`}>{row.expires_on>=isoDate() ? "Valid" : "Expired"}</span>
      <dl className="fee-list"><div><dt>Company</dt><dd>{row.company_name}</dd></div><div><dt>Member ID</dt><dd>{row.serial}</dd></div>
      <div><dt>Issued</dt><dd>{row.issued_on}</dd></div><div><dt>Valid through</dt><dd>{row.expires_on}</dd></div></dl>
    </> : <p>Check the verification code or rescan the QR code printed on the certificate.</p>}<Link className="text-link" href="/verify">Verify another certificate</Link></div>
  </div></PublicFrame>;
}
