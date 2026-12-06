import Link from "next/link";
import { LogIn } from "lucide-react";
import { currentAccount } from "../../lib/auth";
import { manualTesting } from "../../lib/db";
import { Brand, Footer, T } from "./common";
import { Preferences, PublicNavigation } from "./preferences";
export async function PublicFrame({ children }: {children:React.ReactNode}) {
  const account = await currentAccount();
  return <>{manualTesting() && <p className="test-mode-banner">Test portal · Use sample data</p>}<header className="site-header"><div className="site-width header-inner"><Brand/><PublicNavigation/>
    <div className="header-actions"><Preferences/><Link href="/portal/sign-in" className="btn btn-small header-signin"><LogIn size={16}/><T en="Sign in" bn="প্রবেশ করুন"/></Link></div>
  </div></header><main id="main">{children}</main><Footer showApplicationLink={account?.kind !== "member"}/></>;
}
