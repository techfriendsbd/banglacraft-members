import Link from "next/link";
import { redirect } from "next/navigation";
import { LockKeyhole } from "lucide-react";
import { currentAccount } from "../../lib/auth";
import { T } from "../ui/common";
import { ActionForm } from "../ui/forms";
import { PublicFrame } from "../ui/public";

export const metadata = { title:"Back Office sign-in", robots:{ index:false,follow:false } };

export default async function BackOfficeEntry() {
  const account = await currentAccount();
  if (account?.kind === "staff" && account.roles.length > 0) {
    redirect(account.must_change ? "/portal/password" : "/portal/office");
  }
  return <PublicFrame>
    <div className="site-width auth-layout">
      <div className="auth-copy">
        <p className="eyebrow"><LockKeyhole size={18}/><T en="Staff and vendor access" bn="কর্মী ও ভেন্ডর প্রবেশ"/></p>
        <h1><T en="Back Office sign-in" bn="ব্যাক অফিসে প্রবেশ করুন"/></h1>
        <p><T en="Use the staff or vendor ID issued by the Banglacraft Secretariat." bn="বাংলাক্রাফট সচিবালয়ের দেওয়া কর্মী বা ভেন্ডর আইডি ব্যবহার করুন।"/></p>
        <p><a className="text-link" href="mailto:info@banglacraft.org"><T en="Contact the Secretariat for access" bn="প্রবেশের জন্য সচিবালয়ে যোগাযোগ করুন"/></a></p>
      </div>
      <div className="panel auth-panel">
        <ActionForm operation="backoffice-sign-in" label="Sign in to Back Office" labelBn="ব্যাক অফিসে প্রবেশ করুন">
          <label className="field"><span><T en="Staff or vendor ID" bn="কর্মী বা ভেন্ডর আইডি"/></span>
            <input name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={64} required/>
          </label>
          <label className="field"><span><T en="Password" bn="পাসওয়ার্ড"/></span>
            <input type="password" name="password" autoComplete="current-password" maxLength={128} required/>
          </label>
        </ActionForm>
        <Link className="text-link" href="/portal/sign-in"><T en="Member or applicant sign-in" bn="সদস্য বা আবেদনকারী প্রবেশ"/></Link>
      </div>
    </div>
  </PublicFrame>;
}
