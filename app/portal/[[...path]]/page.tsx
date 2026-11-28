import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Bell, Building2, ClipboardList, Download, FileCheck2, HandCoins, Layers3, LockKeyhole, Search, ShieldCheck, UsersRound } from "lucide-react";
import { accountHome, currentAccount, minimumPasswordLength } from "../../../lib/auth";
import { certificateName } from "../../../lib/certificates";
import { fiscalYear, forms, moneyLabel, titles } from "../../../lib/catalog";
import { hasRole, InputError, isSuperAdmin, isoDate, pilot, query, reference, type Account, type PortalRequest } from "../../../lib/db";
import { certificates, notifications, officeQueue, recent, report, requestDetails } from "../../../lib/read-model";
import { memberRecord, members } from "../../../lib/register";
import { feeVersions, stageFor } from "../../../lib/workflow";
import { officeAddress, ServiceCards, Status, T } from "../../ui/common";
import { ActionForm, RequestForm } from "../../ui/forms";
import { PublicFrame } from "../../ui/public";
import { dateLabel, RecordView } from "../../ui/record";
import { Workspace } from "../../ui/workspace";
import { StaffAccounts } from "../../ui/staff-accounts";

export const dynamic = "force-dynamic";
export const metadata = { title:"Member workspace",robots:{ index:false,follow:false } };
type SearchParams = Record<string,string | string[] | undefined>;

function Input({ name,label,type="text",initial,required=true,autoComplete,minLength }: {name:string;label:string;type?:string;initial?:string;required?:boolean;autoComplete?:string;minLength?:number}) {
  return <label className="field"><span>{label}</span><input name={name} type={type} defaultValue={initial} required={required}
    autoComplete={autoComplete} minLength={minLength}
    maxLength={type==="password" ? 128 : 180} inputMode={name==="code" ? "numeric" : undefined}/></label>;
}
function AuthPage({ screen,reset,passwordMinimum }: {screen:string;reset:boolean;passwordMinimum:number}) {
  const titles:Record<string,string> = {"sign-in":"Sign in","register":"Create an applicant account","recover":"Recover your password","password":"Change your password","code":"Enter your verification code"};
  const isSignIn = screen==="sign-in";
  const label = screen==="code" ? reset ? "Reset password and sign in" : "Verify and sign in" : screen==="recover" ? "Send verification code" : titles[screen];
  return <PublicFrame><div className="site-width auth-layout"><div className="auth-copy">
    <p className="eyebrow"><LockKeyhole size={18}/> <T en="Secure access" bn="নিরাপদ প্রবেশ"/></p><h1>{titles[screen]}</h1>
    <p>{isSignIn ? "Use your four-digit member ID or applicant email address." :
      screen==="code" ? "If the account is eligible, the portal sends a six-digit code to its registered email." :
      screen==="password" ? `Use at least ${passwordMinimum} characters for your new password.` : screen==="recover" ? "Enter your member ID or applicant email." : "Verify your email before starting your membership application."}</p>
    <p className="muted">Need help? <a className="text-link" href="mailto:info@banglacraft.org">Contact the Secretariat</a>.</p>
  </div><div className="panel auth-panel">
    {pilot() && isSignIn && <p className="notice">Member and applicant access will open when the portal launches.</p>}
    {pilot() && ["register","recover"].includes(screen) ? <div className="notice">This service will open when the portal launches.</div> :
      <ActionForm operation={screen} label={label}>
        {["sign-in","recover"].includes(screen) && <Input name="username" label="Username or member ID" autoComplete="username"/>}
        {screen==="register" && <><Input name="name" label="Your name" autoComplete="name"/><Input name="email" label="Email address" autoComplete="email" type="email"/></>}
        {screen==="code" && <Input name="code" label="Verification code" autoComplete="one-time-code"/>}
        {screen==="password" && <Input name="current" label="Current password" autoComplete="current-password" type="password"/>}
        {(screen==="sign-in" || screen==="register" || screen==="password" || (screen==="code" && reset)) && <Input name="password" label={screen==="password" || reset ? "New password" : "Password"} autoComplete={isSignIn ? "current-password" : "new-password"} minLength={isSignIn ? undefined : passwordMinimum} type="password"/>}
      </ActionForm>}
    {isSignIn && !pilot() && <div className="form-links"><Link href="/portal/recover">Forgot password?</Link><Link href="/portal/register">New applicant?</Link></div>}
    {isSignIn && <Link className="text-link" href="/backoffice"><T en="Staff and vendor sign-in" bn="কর্মী ও ভেন্ডর প্রবেশ"/></Link>}
    {!isSignIn && screen!=="password" && <Link className="text-link" href="/portal/sign-in">Back to sign in</Link>}
  </div></div></PublicFrame>;
}
function Heading({ title,sub,children }: {title:string;sub?:string;children?:React.ReactNode}) {
  return <div className="workspace-title"><div><h1>{title}</h1>{sub && <p>{sub}</p>}</div>{children}</div>;
}
function Empty({ text,children }: {text:string;children?:React.ReactNode}) {
  return <div className="empty"><ClipboardList size={26} aria-hidden="true"/><p>{text}</p>{children}</div>;
}
function RequestList({ rows,staff = false }: {rows:Partial<PortalRequest>[] | Record<string, unknown>[];staff?:boolean}) {
  if (!rows.length) return <Empty text={staff ? "There are no requests in this view." : "You haven’t started any requests yet."}/>;
  return <div className="table-scroll"><table><thead><tr><th>Request</th>{staff && <th>Company</th>}<th>Status</th><th>Updated</th></tr></thead><tbody>
    {(rows as (PortalRequest & {company?:string;payment_state?:string})[]).map(row=><tr key={row.id}><td><Link href={`/portal/request/${row.id}`}><strong>{titles[row.kind]}</strong><small>{reference(row.id)}</small></Link></td>
      {staff && <td>{row.company || "—"}</td>}<td><Status value={row.state}/>{row.payment_state && <small className="muted">{row.payment_state}</small>}</td><td>{dateLabel(row.updated_at)}</td></tr>)}
  </tbody></table></div>;
}
function Pager({ page,path,more }: {page:number;path:string;more:boolean}) {
  return <div className="pager">{page>1 && <Link href={path+(page-1)} className="btn btn-outline">Previous page</Link>}{more && <Link href={path+(page+1)} className="btn btn-outline">Next page</Link>}</div>;
}
async function Office({ account,search }: {account:Account;search:SearchParams}) {
  const mode = search.view==="all" ? "all" : "queue";
  const page = Math.min(10000,Math.max(1,Math.floor(Number(search.page)||1)));
  const rows = await officeQueue(account,mode,page);
  return <><Heading title="Work queue" sub="Review applications, service requests, and payments you can act on."/>
    <section className="panel"><div className="tabs" aria-label="Work queue view"><Link href="/portal/office" aria-current={mode==="queue" ? "page" : undefined}>My role queues</Link><Link href="/portal/office?view=all" aria-current={mode==="all" ? "page" : undefined}>All requests</Link></div>
    <RequestList rows={rows} staff/><Pager page={page} path={`?view=${mode}&page=`} more={rows.length===30}/></section></>;
}
async function Home({ account }: {account:Account}) {
  const rows = await recent(account);
  const member = account.company_id ? await memberRecord(account.username) : null;
  const application = rows.find(row=>row.kind==="membership" && row.state!=="declined");
  if (account.kind==="applicant") return <><Heading title="Membership application" sub="Complete your application and track its progress here."/>
    <div className="welcome"><div><h2>{application ? "Continue your application" : "Apply to join Banglacraft"}</h2><p>Ordinary and Associate membership each require a total joining payment of ৳20,000.</p></div>
    <Link className="btn" href={application ? `/portal/request/${application.id}` : "/portal/new/membership"}>{application ? "View application" : "Start application"}</Link></div>
    <section className="panel"><h2>Recent activity</h2><RequestList rows={rows.slice(0,5)}/></section></>;
  const paid = member?.paid_through >= fiscalYear();
  return <><Heading title="Member overview" sub={member?.name || account.name}/>
    <div className="welcome"><div><p className="eyebrow"><ShieldCheck size={17}/> Membership · {account.username}</p><h2>{paid ? "Your annual dues are current" : "Manage your annual dues"}</h2>
    <p>{paid ? `Paid through June 30, ${member?.paid_through}.` : "Annual dues are ৳5,000 for each July–June membership year."}</p></div>
    <Link className="btn" href={paid ? "/portal/certificates" : "/portal/new/renewal"}>{paid ? "View certificates" : "Renew membership"}</Link></div>
    <section className="stack"><h2>Request a service</h2><ServiceCards member/>
    <div className="actions"><Link className="btn btn-outline" href="/portal/new/profile"><Building2 size={18}/>Update profile</Link><Link className="btn btn-outline" href="/portal/new/enquiry"><Bell size={18}/>General enquiry</Link></div></section>
    <section className="panel"><div className="section-heading"><h2>Recent requests</h2><Link className="text-link" href="/portal/requests">View all requests</Link></div><RequestList rows={rows.slice(0,5)}/></section></>;
}
async function RegisterList({ search }: {search:SearchParams}) {
  const q = typeof search.q==="string" ? search.q.slice(0,100) : "";
  const page = Math.min(10000,Math.max(1,Math.floor(Number(search.page)||1)));
  const data = await members(q,page);
  return <><Heading title="Member register" sub="Find an organization by its name or four-digit member ID."/>
    <section className="panel"><form className="filter-bar" method="get"><label className="field"><span>Company or member ID</span><input name="q" defaultValue={q} maxLength={100} placeholder="Search the register"/></label><button className="btn"><Search size={17}/>Search</button></form>
    {!data.length ? <Empty text="No members match this search."/> : <div className="table-scroll"><table><thead><tr><th>Member ID</th><th>Company</th><th>Category</th><th>Status</th><th>Dues paid through</th></tr></thead><tbody>
      {data.map(row=><tr key={row.serial}><td><Link href={`/portal/members/${row.serial}`}>{row.serial}</Link></td><td>{row.name}</td><td>{row.category || "—"}</td><td><Status value={row.status}/></td><td>{row.paid_through ? `June ${row.paid_through}` : "—"}</td></tr>)}
    </tbody></table></div>}<Pager page={page} path={`?q=${encodeURIComponent(q)}&page=`} more={data.length===30}/></section></>;
}
async function MemberProfile({ serial,account }: {serial:string;account:Account}) {
  const row = await memberRecord(serial);
  if (!row) notFound();
  const [events,archive,receipts] = await Promise.all([
    query("select a.action,a.role,a.created_at,ac.name from audit a left join accounts ac on ac.id=a.actor where a.company_id=$1 order by a.id desc limit 30",[row.company_id]),
    query("select id,kind,issued_on::text,expires_on::text from certificates where company_id=$1 and kind in ('membership','renewal') order by issued_on desc",[row.company_id]),
    query("select reference,amount,year,receipt_date::text from historical_receipts where company_id=$1 order by receipt_date desc",[row.company_id]),
  ]);
  const edit = hasRole(account,"operator","admin","vendor");
  const secretary = account.office==="secretary";
  return <><Link href="/portal/members" className="text-link">Member register</Link><Heading title={row.name} sub={`Member ${row.serial}`}><Status value={row.status}/></Heading>
    <section className="panel"><h2>Company record</h2>
    {edit ? <ActionForm operation="member" base={{serial}} label="Save member record"><div className="fields">
      <Input name="name" label="Company name" initial={row.name}/><Input name="through" label="Dues paid through (June year)" initial={String(row.paid_through || "")} required={false}/>
      <label className="field"><span>Category</span><select name="category" defaultValue={row.category || ""}><option value="">Unverified</option><option value="ordinary">Ordinary</option><option value="associate">Associate</option></select></label>
      <label className="field"><span>Membership status</span><select name="status" defaultValue={row.status}><option value="unverified">Unverified</option><option value="active">Active</option><option value="inactive">Inactive</option></select></label>
      <Input name="address" label="Registered address" initial={row.profile.address} required={false}/><Input name="phone" label="Phone" initial={row.profile.phone} type="tel" required={false}/>
      {secretary ? <><Input name="representative" label="Representative" initial={row.representative}/><Input name="email" label="Registered email" initial={row.email || ""} type="email" required={false}/>
      <Input name="password" label="New temporary password" type="password" autoComplete="new-password" required={false}/>
      <label className="check-field"><input type="checkbox" name="verified" defaultChecked={row.email_verified}/> Registered address verified with the representative</label></> :
      <><input type="hidden" name="representative" value={row.representative}/><input type="hidden" name="email" value={row.email || ""}/>{row.email_verified && <input type="hidden" name="verified" value="on"/>}
      <p>{row.representative} · {row.email || "Email unavailable"}</p></>}
    </div></ActionForm> : <p>{row.representative} · {row.email || "Email unavailable"} · {row.category || "Category unverified"}</p>}
    </section>
    {edit && <section className="panel"><h2>Authorized signature</h2>{row.signature && <p><a className="text-link" href={`/api/files/${row.signature}`}>Download current signature</a></p>}
      <ActionForm operation="member-signature" base={{serial}} label="Upload signature" multipart><label className="field"><span>Signature image (JPEG or PNG)</span><input type="file" name="file" accept="image/png,image/jpeg" required/></label></ActionForm></section>}
    <div className="content-grid record-grid"><section className="panel"><h2>Membership archive</h2>
      {archive.length===0 && receipts.length===0 && <Empty text="No historical documents or receipts recorded."/>}
      <ul className="file-list">{archive.map(cert=><li key={cert.id}><FileCheck2 size={18}/><a href={`/api/files/${cert.id}?type=certificate`}>Membership Certificate · {dateLabel(cert.issued_on)}</a></li>)}
      {receipts.map(item=><li key={item.reference}><HandCoins size={18}/><span>{item.reference} · ৳{moneyLabel(item.amount)} · {dateLabel(item.receipt_date)}</span></li>)}</ul>
    </section><section className="panel"><h2>Record activity</h2><ol className="timeline">{events.map((entry,index)=><li key={index}><time>{dateLabel(entry.created_at)}</time><strong>{entry.action}</strong><small>{entry.name} · {entry.role}</small></li>)}</ol></section></div>
  </>;
}
async function Reports({ search }: {search:SearchParams}) {
  const year = fiscalYear();
  const mode = ["calendar","custom"].includes(String(search.range)) ? String(search.range) : "fiscal";
  const calendar = Number(isoDate().slice(0,4));
  const start = mode==="calendar" ? `${calendar}-01-01` : mode==="custom" && validDate(search.start) ? String(search.start) : `${year-1}-07-01`;
  const end = mode==="calendar" ? `${calendar}-12-31` : mode==="custom" && validDate(search.end) ? String(search.end) : `${year}-06-30`;
  const [groups,services,ledger] = await report(start,end,mode==="fiscal" ? year : fiscalYear(new Date(end+"T00:00:00Z")));
  const count = (status:string) => groups.find(row=>row.status===status)?.total || 0;
  const total = (field:string) => groups.reduce((sum,row)=>sum+Number(row[field]),0);
  return <><Heading title="Reports" sub="Membership standing, service volumes, and verified collections."/>
    <section className="panel"><form className="filter-bar" method="get"><label className="field"><span>Reporting period</span><select name="range" defaultValue={mode}><option value="fiscal">July–June membership year</option><option value="calendar">Calendar year</option><option value="custom">Custom range</option></select></label>
      <Input name="start" label="Custom start" type="date" initial={start} required={false}/><Input name="end" label="Custom end" type="date" initial={end} required={false}/><button className="btn">Apply dates</button></form>
      <p className="muted">{dateLabel(start)} to {dateLabel(end)}</p></section>
    <div className="stats">{[["Active",count("active")],["Inactive",count("inactive")],["Unverified",count("unverified")],["Paid dues",total("paid")],["Unpaid active",total("due")],["Outstanding",`৳${moneyLabel(total("due")*5000)}`]].map(([name,value])=><div className="stat" key={name}><span>{name}</span><strong>{value}</strong></div>)}</div>
    <section className="panel"><h2>Service activity</h2>{services.length ? <div className="table-scroll"><table><thead><tr><th>Service</th><th>Received</th><th>Served</th><th>Open</th><th>Awaiting payment</th></tr></thead><tbody>
      {services.map(item=><tr key={item.kind}><td>{titles[item.kind]}</td><td>{item.received}</td><td>{item.served}</td><td>{item.open}</td><td>{item.awaiting}</td></tr>)}</tbody></table></div> : <Empty text="No service activity for this period."/>}</section>
    <section className="panel"><h2>Collections</h2>{ledger.length ? <div className="table-scroll"><table><thead><tr><th>Fee type</th><th>Channel</th><th>Gross</th><th>Refunds</th><th>Net</th></tr></thead><tbody>
      {ledger.map(item=><tr key={item.kind+item.channel}><td>{titles[item.kind]}</td><td>{item.channel}</td><td>৳{moneyLabel(item.gross)}</td><td>৳{moneyLabel(item.refunds)}</td><td>৳{moneyLabel(item.gross-item.refunds)}</td></tr>)}</tbody></table></div> : <Empty text="No verified collections for this period."/>}</section></>;
}
function validDate(value:unknown) {
  if (typeof value!=="string" || !/^20\d{2}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value+"T00:00:00Z");
  return Number.isFinite(date.valueOf()) && date.toISOString().startsWith(value);
}
async function Fees({ account }: {account:Account}) {
  const versions = await feeVersions(account);
  return <><Heading title="Cash Incentive fee schedule" sub="Charges use the first inclusive USD ceiling that covers the verified net FOB."/>
    <section className="panel"><h2>Fee versions</h2>{versions.map(version=><details className="decision-options" key={version.id}><summary>{dateLabel(version.effective)} · {version.state} · {version.bands.length} bands</summary>
      <div className="table-scroll"><table><thead><tr><th>Ceiling (USD)</th><th>Flat charge (BDT)</th></tr></thead><tbody>{version.bands.map(([limit,amount])=><tr key={limit}><td>{moneyLabel(limit)}</td><td>{moneyLabel(amount)}</td></tr>)}</tbody></table></div>
      {account.office==="secretary" && hasRole(account,"approver") && version.state==="draft" && <ActionForm operation="fees" base={{id:version.id,action:"publish"}} label="Publish fee version"/>}</details>)}</section>
    <section className="panel"><h2>Create a fee draft</h2><ActionForm operation="fees" label="Save draft"><Input name="effective" label="Effective date" type="date" initial={isoDate()}/>
      <label className="field"><span>One USD ceiling and BDT charge per line, separated by a comma</span><textarea name="bands" rows={10} defaultValue={versions.find(item=>item.state==="published")?.bands.map(pair=>pair.join(",")).join("\n")} required/></label></ActionForm></section></>;
}
function History() {
  return <><Heading title="Historical records" sub="Add existing office receipts or membership certificates using their original dates."/>
    <div className="content-grid"><section className="panel"><h2>Record a receipt</h2><ActionForm operation="historical" base={{kind:"receipt"}} label="Save historical receipt" multipart>
      <Input name="serial" label="Member ID"/><Input name="reference" label="Receipt reference"/><Input name="date" label="Original receipt date" type="date"/><Input name="year" label="Membership year ending in June"/><Input name="amount" label="Amount (BDT)"/>
    </ActionForm></section><section className="panel"><h2>Archive a certificate</h2><ActionForm operation="historical" base={{kind:"certificate"}} label="Save historical certificate" multipart>
      <Input name="serial" label="Member ID"/><Input name="date" label="Original issue date" type="date"/><Input name="expires" label="Expiry date" type="date"/><label className="field"><span>Certificate PDF</span><input type="file" name="file" accept="application/pdf" required/></label>
    </ActionForm></section></div></>;
}
async function getContent(account:Account,path:string[],search:SearchParams) {
  const [screen,id,action] = path;
  const staff = account.kind==="staff";
  if (isSuperAdmin(account)) {
    if (screen==="staff" && !action) return <StaffAccounts account={account} target={id}/>;
    notFound();
  }
  if (screen==="home" && !id && !staff) return <Home account={account}/>;
  if (screen==="office" && !id && staff) return <Office account={account} search={search}/>;
  if (screen==="reports" && !id && staff) return <Reports search={search}/>;
  if (screen==="members" && staff) return id ? <MemberProfile serial={id} account={account}/> : <RegisterList search={search}/>;
  if (screen==="fees" && !id && staff) {
    if (!(hasRole(account,"admin","vendor") || account.office==="secretary")) notFound();
    return <Fees account={account}/>;
  }
  if (screen==="history" && !id && hasRole(account,"operator")) return <History/>;
  if (screen==="requests" && !id && !staff) return <><Heading title="My requests" sub="Open a request to check its status or continue a draft."/><section className="panel"><RequestList rows={await recent(account)}/></section></>;
  if (screen==="notifications" && !id) {
    const messages = await notifications(account);
    return <><Heading title="Notifications" sub="Updates on payments, requests, and approvals.">
      {messages.some(item=>!item.read_at) && <ActionForm operation="read" label="Mark all read" secondary/>}</Heading>
      <section className="panel">{messages.length ? <ul className="notifications">{messages.map(item=><li key={item.id}><Bell size={19}/><div><strong>{item.message}</strong><small>{dateLabel(item.created_at)}{item.read_at ? "" : " · Unread"}</small></div>
        {item.request_id && account.office!=="president" && <Link className="text-link" href={`/portal/request/${item.request_id}`}>Open request</Link>}</li>)}</ul> : <Empty text="You have no notifications yet."/>}</section></>;
  }
  if (screen==="certificates" && !id && account.kind==="member") {
    const data = await certificates(account);
    return <><Heading title="Certificates" sub="Download issued certificates and earlier membership records."/>
      <section className="panel">{data.length ? <div className="stack">{data.map(cert=><div className="payment-row" key={cert.id}>
        <div><strong>{certificateName(cert.kind)}</strong><p className="muted">Issued {dateLabel(cert.issued_on)}{cert.expires_on && " · Valid through "+dateLabel(cert.expires_on)}</p></div>
        <a className="btn btn-outline" href={`/api/files/${cert.id}?type=certificate`}><Download size={18}/>Download</a></div>)}</div> : <Empty text="Issued certificates will appear here."/>}</section></>;
  }
  if (screen==="new" && id && !staff && Object.hasOwn(forms,id) && (account.kind==="applicant" ? id==="membership" : id!=="membership")) {
    const member = account.company_id ? await memberRecord(account.username) : null;
    const initial:PortalRequest["data"] = {};
    if (id==="membership") Object.assign(initial,{ email:account.email || "",representative:account.name });
    if (id==="enquiry") Object.assign(initial,{ email:account.email || "",name:account.name });
    if (member) {
      if (["cash-incentive","origin","noc"].includes(id)) Object.assign(initial,{ exporter:member.name,exporterAddress:member.profile.address || "" });
      if (id==="profile") Object.assign(initial,{ company:member.name,representative:account.name,email:account.email || "",phone:member.profile.phone || "",address:member.profile.address || "",title:member.profile.title || "" });
      if (id==="letter") Object.assign(initial,{ representative:account.name,title:member.profile.title || "" });
    }
    return <><Heading title={titles[id]} sub={id==="enquiry" ? officeAddress : "Complete the required fields and save your progress at any time."}/><RequestForm kind={id} initial={initial}/></>;
  }
  if (screen==="request" && id && (!action || action==="edit")) {
    const details = await requestDetails(account,id);
    const {row,limited} = details;
    if (action==="edit") {
      const mayEdit = staff ? !limited && row.state!=="approver" && stageFor(account,row) : ["draft","corrections"].includes(row.state);
      if (!mayEdit) notFound();
      return <><Link className="text-link" href={`/portal/request/${row.id}`}>Back to request</Link><Heading title={titles[row.kind]} sub={reference(row.id)}/>
        <RequestForm kind={row.kind} id={row.id} initial={row.data} assets={details.assets as {id:string;name:string;category:string}[]} staff={staff} correction={row.state==="corrections"}/></>;
    }
    return <RecordView details={details} account={account}/>;
  }
  if (screen==="payment") {
    if (!id || id==="status") return <Heading title="Payment status unavailable" sub="Open your request to see the latest verified payment status."/>;
    const { row } = await requestDetails(account,id);
    return <><Heading title="Payment status" sub="Check the request for the latest verified result."/><div className="panel">
      <Status value={row.state}/><p>Request {reference(row.id)} · ৳{moneyLabel(row.amount)}</p><Link className="btn" href={`/portal/request/${row.id}`}>View request</Link></div></>;
  }
  notFound();
}
export default async function Portal({ params,searchParams }: {params:Promise<{path?:string[]}>;searchParams:Promise<SearchParams>}) {
  const [{ path = [] },search,account] = await Promise.all([params,searchParams,currentAccount()]);
  const [screen] = path;
  if (!screen) redirect(account ? accountHome(account) : "/portal/sign-in");
  if (["sign-in","register","recover","code","password"].includes(screen)) {
    if (screen==="password" && !account) redirect("/portal/sign-in");
    if (screen!=="password" && account) redirect(accountHome(account));
    return <AuthPage screen={screen} reset={search.reset==="1"} passwordMinimum={minimumPasswordLength(account?.kind)}/>;
  }
  if (!account) redirect(["office","members","reports","fees","history","staff"].includes(screen) ? "/backoffice" : "/portal/sign-in");
  if (account.must_change) redirect("/portal/password");
  if (pilot() && account.kind!=="staff") redirect("/portal/sign-in");
  let content;
  try { content = await getContent(account,path,search); }
  catch (error) { if (error instanceof InputError && [403,404].includes(error.status)) notFound(); throw error; }
  return <Workspace account={account} section={screen==="request" ? account.kind==="staff" ? "office" : "requests" : screen}>{content}</Workspace>;
}
