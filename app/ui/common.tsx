import Link from "next/link";
import Image from "next/image";
import { ArrowUpRight, BadgeCheck, CircleHelp, FileCheck2, Globe2, HandCoins, Mail, MapPin, ScrollText, ShieldCheck } from "lucide-react";
import { services, statuses } from "../../lib/catalog";

export const officeAddress = "Fare Diya Complex (3rd Floor), 11/8/E, Free School Street, Panthapath, Dhaka-1205";
const symbols = { coins:HandCoins, globe:Globe2, letter:ScrollText, shield:ShieldCheck, profile:BadgeCheck, renewal:FileCheck2, enquiry:CircleHelp };
export function ServiceIcon({ name }: {name:string}) {
  const Icon = symbols[name as keyof typeof symbols] || FileCheck2;
  return <Icon size={23} strokeWidth={1.65} aria-hidden="true"/>;
}
export function Brand({ caption = "Member Portal" }: {caption?:string}) {
  return <Link href="/" className="brand"><Image src="/brand/logo.png" alt="" width={44} height={44}/><span><strong>Banglacraft</strong><small>{caption}</small></span></Link>;
}
export function Status({ value, kind }: {value:string;kind?:string}) {
  const label = value === "issuing" && kind === "membership" ? "Approved · Certificate pending" : statuses[value] || value;
  return <span className={`status status-${value}`}>{label}</span>;
}
export function ServiceCards({ member = false }: {member?:boolean}) {
  const descriptions = [
    "রপ্তানি আয় ও স্থানীয় উপকরণের প্রত্যয়নের জন্য আবেদন করুন।", "রপ্তানি চালানের জন্য জিএসপি ফর্ম এ সনদের আবেদন করুন।",
    "অনুষ্ঠান, অর্থায়ন বা অন্যান্য প্রয়োজনে প্রত্যয়নপত্রের আবেদন করুন।", "বন্ডের আওতায় ফেরতযোগ্য কাঁচামাল আমদানির অনাপত্তিপত্রের আবেদন করুন।",
  ];
  return <div className="service-grid">{services.map((item,index) =>
    <Link className="service-card" key={item.key} href={member ? `/portal/new/${item.key}` : `/services/${item.key}`}>
      <span className={`service-icon service-icon-${index}`}><ServiceIcon name={item.icon}/></span>
      <h3><T en={item.name} bn={item.bn}/></h3>
      <p><T en={item.description} bn={descriptions[index]}/></p>
      <span className="card-action"><T en={member ? "Start request" : "Service details"} bn={member ? "আবেদন শুরু" : "সেবার বিবরণ"}/><ArrowUpRight aria-hidden="true" size={15}/></span>
    </Link>)}</div>;
}
export function T({ en,bn }: {en:string;bn:string}) {
  return <><span className="text-en" lang="en">{en}</span><span className="text-bn" lang="bn">{bn}</span></>;
}
export function Footer({ showApplicationLink }: {showApplicationLink:boolean}) {
  return <footer className="site-footer" id="contact"><div className="site-width footer-inner">
    <div><Brand caption="Est. 1979"/><p>Bangladesh Handicrafts Manufacturers<br/>and Exporters Association</p>
      <Link href="/backoffice"><T en="Back Office" bn="অফিস"/></Link></div>
    <div><h2><T en="Portal" bn="পোর্টাল"/></h2><Link href="/#services">Member services</Link>{showApplicationLink && <Link href="/membership">Become a member</Link>}<Link href="/verify">Verify a certificate</Link></div>
    <div><h2><T en="Secretariat" bn="সচিবালয়"/></h2><p className="inline"><MapPin size={17}/>{officeAddress}</p><a className="inline" href="mailto:info@banglacraft.org"><Mail size={17}/>info@banglacraft.org</a></div>
  </div><div className="site-width footer-bottom"><span>© {new Date().getUTCFullYear()} Banglacraft</span><Link href="/association/services"><T en="Export promotion, fairs and training" bn="রপ্তানি, মেলা ও প্রশিক্ষণ"/><ArrowUpRight size={14}/></Link></div></footer>;
}
