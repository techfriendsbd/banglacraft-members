import Link from "next/link";
import { BadgeCheck, FileText } from "lucide-react";
import { documents } from "../../lib/catalog";
import { pilot } from "../../lib/db";
import { T } from "../ui/common";
import { PublicFrame } from "../ui/public";
export const dynamic = "force-dynamic";
export const metadata = { title:"Become a member" };
export default function MembershipPage() {
  const bn = ["আবেদনপত্র","প্রতিনিধির জাতীয় পরিচয়পত্র","পাসপোর্ট আকারের ছবি","ট্রেড লাইসেন্স","টিআইএন সনদ","লিমিটেড কোম্পানির স্মারকলিপি","এক বছরের ব্যাংক বিবরণী"];
  return <PublicFrame><div className="site-width page-body"><p className="eyebrow"><BadgeCheck size={18}/> <T en="Membership" bn="সদস্যপদ"/></p>
    <h1><T en="Become a member" bn="সদস্য হোন"/></h1><p className="lead"><T en="Handicraft manufacturers and exporters can apply under Ordinary or Associate membership." bn="হস্তশিল্প প্রস্তুতকারক ও রপ্তানিকারকেরা সাধারণ বা সহযোগী সদস্যপদের জন্য আবেদন করতে পারেন।"/></p>
    <div className="content-grid"><section className="panel"><h2><T en="Application checklist" bn="আবেদনের কাগজপত্র"/></h2><ul className="checklist">{documents.membership.map((doc,index)=><li key={doc.key}><FileText size={19}/><T en={doc.label} bn={bn[index]}/></li>)}</ul></section>
    <aside className="panel"><h2><T en="Joining fees" bn="ভর্তি ফি"/></h2><dl className="fee-list"><div><dt><T en="Application" bn="আবেদন"/></dt><dd>৳0</dd></div><div><dt><T en="Lifetime admission" bn="এককালীন ভর্তি"/></dt><dd>৳15,000</dd></div><div><dt><T en="First-year dues" bn="প্রথম বছরের চাঁদা"/></dt><dd>৳5,000</dd></div><div><dt><strong><T en="Total" bn="মোট"/></strong></dt><dd><strong>৳20,000</strong></dd></div></dl>
      <p className="muted"><T en="Annual dues are ৳5,000 for each July–June membership year." bn="জুলাই–জুন সদস্যবর্ষের বার্ষিক চাঁদা ৳৫,০০০।"/></p>
      {pilot() ? <div className="notice"><T en="Online applications will open when the portal launches. Contact the Secretariat for membership assistance." bn="পোর্টাল চালু হলে অনলাইন আবেদন শুরু হবে। সাহায্যের জন্য সচিবালয়ে যোগাযোগ করুন।"/></div> : <Link className="btn" href="/portal/register"><T en="Start application" bn="আবেদন শুরু করুন"/></Link>}
    </aside></div>
  </div></PublicFrame>;
}
