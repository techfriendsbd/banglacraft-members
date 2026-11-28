import { ShieldCheck } from "lucide-react";
import { T } from "../ui/common";
import { PublicFrame } from "../ui/public";
import { VerifyForm } from "../ui/forms";
export const metadata = { title:"Verify a certificate" };
export default function VerifyPage() {
  return <PublicFrame><div className="site-width page-body narrow"><p className="eyebrow"><ShieldCheck size={18}/> <T en="Certificate verification" bn="সনদ যাচাই"/></p>
    <h1><T en="Verify a certificate" bn="সনদ যাচাই করুন"/></h1><p className="lead"><T en="Scan the QR code on a membership certificate or enter the verification code from its QR link." bn="সদস্যপদ সনদের কিউআর কোড স্ক্যান করুন বা লিংকের যাচাই কোড লিখুন।"/></p>
    <div className="panel"><VerifyForm/></div>
  </div></PublicFrame>;
}
