import Link from "next/link";
import { Bell, Building2, ClipboardList, Files, House, Inbox, LayoutDashboard, LogOut, Receipt, Settings2, ShoppingCart, UsersRound, ChartNoAxesCombined, Banknote } from "lucide-react";
import { isSuperAdmin, manualTesting, type Account } from "../../lib/db";
import { canManageCashFees } from "../../lib/cash-settings";
import { Brand, T } from "./common";
import { ActionForm } from "./forms";
import { Preferences } from "./preferences";

const feeScheduleLink = ["fees","Fee schedule","ফি তালিকা",Banknote] as const;

export function Workspace({ account, section, children }: {account:Account;section:string;children:React.ReactNode}) {
  const staff = account.kind === "staff";
  const member = account.kind === "member";
  const superadmin = isSuperAdmin(account);
  const routes = superadmin ? [["staff","Staff accounts","কর্মী অ্যাকাউন্ট",UsersRound],feeScheduleLink] as const : staff ? [
    ["dashboard","Dashboard","ড্যাশবোর্ড",LayoutDashboard],["office","Work queue","কাজের তালিকা",ClipboardList],["members","Member register","সদস্য তালিকা",UsersRound],
    ["reports","Reports","প্রতিবেদন",ChartNoAxesCombined],["notifications","Notifications","বিজ্ঞপ্তি",Bell],
    ...(canManageCashFees(account) ? [feeScheduleLink] : []),
    ...(account.roles.includes("admin") ? [["news","News & Events","সংবাদ ও অনুষ্ঠান",Files] as const] : []),
    ...(account.roles.includes("admin") ? [["cash-settings","Cash Incentive settings","নগদ সহায়তার সেটিংস",Settings2] as const] : []),
    ...(account.roles.includes("operator") ? [
      ["homepage","Homepage","প্রচ্ছদ",House] as const,
      ["history","Historical records","পুরোনো রেকর্ড",Receipt] as const,
    ] : []),
    ...(manualTesting() && account.office==="secretary" ? [["test-inbox","Test email inbox","পরীক্ষার ইমেইল",Inbox] as const] : []),
  ] as const : [
    ["home",member ? "Services" : "Overview",member ? "সেবাসমূহ" : "সংক্ষিপ্ত বিবরণ",House],
    ["requests","My requests","আমার আবেদন",ClipboardList],
    ...(member ? [
      ["cart","Cash Incentive cart","নগদ সহায়তার কার্ট",ShoppingCart] as const,
      ["buyers","Saved buyers","সংরক্ষিত ক্রেতা",Building2] as const,
      ["certificates","Certificates","সনদসমূহ",Files] as const,
    ] : []),
    ["notifications","Notifications","বিজ্ঞপ্তি",Bell],
  ] as const;
  return <div className="workspace"><aside className="sidebar"><Brand caption={staff ? "Back Office" : "Member Portal"}/>
    <nav aria-label={staff ? "Back office" : "Member portal"}>{routes.map(([key,en,bn,Icon])=><Link href={`/portal/${key}`} key={key} aria-current={key===section ? "page" : undefined}><Icon size={19}/><T en={en} bn={bn}/></Link>)}</nav>
    <Link className="settings-link" href="/portal/password"><Settings2 size={19}/><T en="Change password" bn="পাসওয়ার্ড পরিবর্তন"/></Link>
  </aside>
  <div className="workspace-main"><header className="workspace-header"><div><strong>{account.name}</strong><small>{superadmin ? "Super Admin" : staff ? account.office ? `${account.office} · ${account.roles.join(", ")}` : account.roles.join(", ") : account.kind==="member" ? `Member ${account.username}` : "Membership applicant"}</small></div>
    <div className="header-actions"><Preferences/><ActionForm operation="sign-out" base={{backOffice:staff}} label="Sign out" secondary className="signout"/><LogOut size={17} className="logout-symbol" aria-hidden="true"/></div>
  </header><main className="workspace-body" id="main">{manualTesting() && <p className="test-mode-banner">Test portal · Use sample data</p>}{children}</main></div></div>;
}

export function Heading({ title,sub,children }: {title:string;sub?:string;children?:React.ReactNode}) {
  return <div className="workspace-title"><div><h1>{title}</h1>{sub && <p>{sub}</p>}</div>{children}</div>;
}
