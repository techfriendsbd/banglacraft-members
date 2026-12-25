import Link from "next/link";
import { BadgeCheck, FileText } from "lucide-react";
import { currentAccount, currentGuestAccount } from "../../lib/auth";
import { annualMembershipDues, cardTestAmount, membershipAdmissionFee, membershipDocuments, membershipJoiningFee, moneyLabel } from "../../lib/catalog";
import { portalMode } from "../../lib/db";
import { checkoutMethod, liveTestCheckout } from "../../lib/payments";
import { openMembershipApplication } from "../../lib/read-model";
import { T } from "../ui/common";
import { PublicFrame } from "../ui/public";
export const dynamic = "force-dynamic";
export const metadata = { title:"Become a member" };
export default async function MembershipPage() {
  const [account,guest] = await Promise.all([currentAccount(),currentGuestAccount()]);
  const legacyApplication = !account && guest && await openMembershipApplication(guest.id);
  const intakeOpen = portalMode()==="full";
  const method = checkoutMethod(undefined,"membership");
  const pilotCharge = method === "sslcommerz" && liveTestCheckout() ? `৳${moneyLabel(cardTestAmount(membershipJoiningFee))}` : null;
  return <PublicFrame><div className="site-width page-body"><p className="eyebrow"><BadgeCheck size={18}/> <T en="Membership" bn="সদস্যপদ"/></p>
    <nav className="tabs" aria-label="Membership">
      <Link href="/association/members-benefit"><T en="Member benefits" bn="সদস্যদের সুবিধা"/></Link>
      <Link href="/association/all-member-list"><T en="Member directory" bn="সদস্য তালিকা"/></Link>
      <Link href="/association/exporter-list"><T en="Exporter directory" bn="রপ্তানিকারক তালিকা"/></Link>
    </nav>
    <h1><T en="Become a member" bn="সদস্য হোন"/></h1><p className="lead"><T
      en="Handicraft manufacturers and exporters can apply for membership. New members start as Associate members and become Ordinary members three months after joining."
      bn="হস্তশিল্প প্রস্তুতকারক ও রপ্তানিকারকেরা সদস্যপদের জন্য আবেদন করতে পারেন। নতুন সদস্যরা সহযোগী সদস্য হিসেবে যোগ দেন এবং যোগদানের তিন মাস পর সাধারণ সদস্য হন।"/></p>
    <div className="content-grid"><section className="panel"><h2><T en="Application checklist" bn="আবেদনের কাগজপত্র"/></h2><ul className="checklist">
      {membershipDocuments.map(doc=><li key={doc.key}><FileText size={19}/><T en={doc.hint ? `${doc.label} (${doc.hint.toLowerCase()})` : doc.label} bn={doc.bn!}/></li>)}
    </ul></section>
    <aside className="panel"><h2><T en="Joining fees" bn="ভর্তি ফি"/></h2><dl className="fee-list"><div><dt><T en="Application" bn="আবেদন"/></dt><dd>৳0</dd></div><div><dt><T en="Lifetime admission" bn="এককালীন ভর্তি"/></dt><dd>৳{moneyLabel(membershipAdmissionFee)}</dd></div><div><dt><T en="First-year dues" bn="প্রথম বছরের চাঁদা"/></dt><dd>৳{moneyLabel(annualMembershipDues)}</dd></div><div><dt><strong><T en="Total due with application" bn="আবেদনের সঙ্গে মোট পরিশোধযোগ্য"/></strong></dt><dd><strong>৳{moneyLabel(membershipJoiningFee)}</strong></dd></div></dl>
      <p><T en="Your application goes to review once Banglacraft confirms your payment." bn="বাংলাক্রাফট পেমেন্ট নিশ্চিত করার পর আপনার আবেদন পর্যালোচনায় যাবে।"/></p>
      <p className="muted">{pilotCharge ? <T en={`During the pilot, pay ${pilotCharge} online with SSLCommerz after submitting the form.`}
        bn={`পরীক্ষামূলক কার্যক্রম চলাকালে ফর্ম জমা দেওয়ার পর এসএসএলকমার্জের মাধ্যমে অনলাইনে ${pilotCharge} পরিশোধ করুন।`}/> :
        method === "sslcommerz" ? <T en="Complete the form, then pay online with SSLCommerz." bn="ফর্ম পূরণ করে এসএসএলকমার্জের মাধ্যমে অনলাইনে ফি পরিশোধ করুন।"/> :
        method === "test" ? <T en="Complete the form, then use test payment confirmation." bn="ফর্ম পূরণ করে পরীক্ষামূলক পেমেন্ট নিশ্চিত করুন।"/> :
        <T en="After completing the form, contact the Secretariat to arrange payment. Keep your application reference." bn="ফর্ম পূরণ করার পর ফি পরিশোধের জন্য সচিবালয়ের সঙ্গে যোগাযোগ করুন। আবেদনের রেফারেন্সটি সংরক্ষণ করুন।"/>}</p>
      {legacyApplication && <Link className="btn" href="/portal/application"><T en="Resume existing application" bn="আগের আবেদনটি চালিয়ে যান"/></Link>}
      {account?.kind==="applicant" && intakeOpen && <Link className="btn" href="/portal/home"><T en="Go to membership application" bn="সদস্যপদের আবেদনে যান"/></Link>}
      {!account && !legacyApplication && (intakeOpen ? <div className="actions">
        <Link className="btn" href="/portal/register"><T en="Create an applicant account" bn="আবেদনকারীর অ্যাকাউন্ট তৈরি করুন"/></Link>
        <Link className="btn btn-outline" href="/portal/sign-in"><T en="Sign in" bn="প্রবেশ করুন"/></Link>
      </div> : <p className="notice"><T en="New online applications are currently closed." bn="নতুন অনলাইন আবেদন বর্তমানে বন্ধ আছে।"/></p>)}
    </aside></div>
  </div></PublicFrame>;
}
