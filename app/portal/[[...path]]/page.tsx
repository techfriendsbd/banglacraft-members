import { HomepageDesk } from "../../ui/homepage-desk";
import { NewsDesk } from "../../ui/news-desk";
import { LiveRequestStatus } from "../../ui/live-request-status";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Bell, Building2, ClipboardList, Download, FileCheck2, HandCoins, Layers3, LockKeyhole, Search, ShieldCheck, UsersRound } from "lucide-react";
import { accountHome, currentAccount, duesPopupSessionKey, currentGuestAccount, manualVerificationCode, minimumPasswordLength } from "../../../lib/auth";
import { certificateName } from "../../../lib/certificates";
import { canManageCashFees, cashDeclarationThreshold } from "../../../lib/cash-settings";
import { cashBuyer, cashBuyers } from "../../../lib/cash-buyers";
import { fiscalYear, forms, gatewayCertificateFees, moneyLabel, nocAttachmentApplication, titles } from "../../../lib/catalog";
import { hasRole, InputError, isSuperAdmin, isoDate, manualTesting, portalAccountAllowed, portalMode, query, reference, requestOpen, type Account, type PortalRequest } from "../../../lib/db";
import { displayFormDate, parseFormDate } from "../../../lib/field-validation";
import { cashIncentiveCart, cashIncentivePayment, certificates, notifications, officeQueue, openMembershipApplication, recent, report, requestDetails } from "../../../lib/read-model";
import { checkoutMethod, liveTestCheckout, membershipSandboxAvailable, sandboxPaymentOutcome } from "../../../lib/payments";
import { memberRecord, members } from "../../../lib/register";
import { cashFeeBands, feeVersions, stageFor } from "../../../lib/workflow";
import { officeAddress, ServiceCards, Status, T } from "../../ui/common";
import { ActionForm, AwaitIssuance, CashBuyerForm, NewPasswordInput, ReportFilterForm, RequestForm, TestVerificationCode } from "../../ui/forms";
import { CheckField, FormField } from "../../ui/form-validation";
import { CashCart } from "../../ui/cash-cart";
import { PublicFrame } from "../../ui/public";
import { CorrectionNotice, dateLabel, RecordView } from "../../ui/record";
import { Heading, Workspace } from "../../ui/workspace";
import { BackOfficeDashboard } from "../../ui/back-office-dashboard";
import { BackOfficeReport, ReportDirectory, ReportRequest, PrintReportButton } from "../../ui/back-office-reports";
import { canViewReports, isReportId, reportPath } from "../../../lib/report-filters";
import { StaffAccounts } from "../../ui/staff-accounts";
import { duesRequired, duesRequiredMessage, membershipBalance, reminderWindow } from "../../../lib/membership-dues";
import { DuesBreakdown, DuesReminder } from "../../ui/membership-dues";
import { previewDuesReminders } from "../../../lib/membership-dues-jobs";
import { MembershipDuesAdmin } from "../../ui/membership-dues-admin";
import { FeeDraftForm } from "../../ui/fee-draft";

export const dynamic = "force-dynamic";
export const metadata = { title:"Member workspace",robots:{ index:false,follow:false } };
type SearchParams = Record<string,string | string[] | undefined>;

function Input({ name,label,type="text",initial,required=true,autoComplete }: {name:string;label:string;type?:string;initial?:string;required?:boolean;autoComplete?:string}) {
  return <FormField label={label} name={name} type={type} defaultValue={initial} required={required}
    autoComplete={autoComplete}
    maxLength={type==="password" ? 128 : 180} inputMode={name==="code" ? "numeric" : undefined}/>;
}
function AuthPage({ screen,reset,passwordMinimum,testCode }: {screen:string;reset:boolean;passwordMinimum:number;testCode?:string}) {
  const titles:Record<string,string> = {"sign-in":"Sign in","register":"Create an applicant account","recover":"Recover your password","password":"Change your password","code":"Enter your verification code"};
  const isSignIn = screen==="sign-in";
  const mode = portalMode();
  const unavailable = (screen==="register" && mode!=="full") || (screen==="recover" && mode==="closed");
  const label = screen==="code" ? reset ? "Reset password and sign in" : "Verify and sign in" : screen==="recover" ? "Send verification code" : titles[screen];
  return <PublicFrame><div className="site-width auth-layout"><div className="auth-copy">
    <p className="eyebrow"><LockKeyhole size={18}/> <T en="Secure access" bn="নিরাপদ প্রবেশ"/></p><h1>{titles[screen]}</h1>
    <p>{isSignIn ? "Enter your email address or four-digit member ID and password. Members then verify a code sent to their registered email." :
      screen==="code" ? manualTesting() ? "Use the six-digit test code shown in this browser." : "If the account is eligible, the portal sends a six-digit code to its registered email." :
      screen==="password" ? `Use at least ${passwordMinimum} characters for your new password.` : screen==="recover" ? "Enter your email address or member ID to receive a verification code." : "Verify your email before starting your membership application."}</p>
    <p className="muted">Need help? <a className="text-link" href="mailto:info@banglacraft.org">Contact the Secretariat</a>.</p>
  </div><div className="panel auth-panel">
    {mode==="closed" && isSignIn && <p className="notice">Member sign-in will open when the portal launches.</p>}
    {unavailable ? <div className="notice">This service is currently unavailable.</div> :
      <ActionForm operation={screen} label={label}>
        {["sign-in","recover"].includes(screen) && <Input name="username" label="Email address or member ID" autoComplete="username"/>}
        {screen==="register" && <Input name="email" label="Email address" autoComplete="email" type="email"/>}
        {screen==="code" && <Input name="code" label="Verification code" autoComplete="one-time-code"/>}
        {screen==="password" && <Input name="current" label="Current password" autoComplete="current-password" type="password"/>}
        {isSignIn && <Input name="password" label="Password" autoComplete="current-password" type="password"/>}
        {(screen==="register" || screen==="password" || (screen==="code" && reset)) &&
          <NewPasswordInput label={screen==="register" ? "Password" : "New password"} minimum={passwordMinimum}/>}
      </ActionForm>}
    {testCode && <TestVerificationCode code={testCode}/>}
    {isSignIn && <div className="form-links">{mode!=="closed" && <Link href="/portal/recover">Forgot password?</Link>}
      {mode==="full" && <Link href="/portal/register">Create an applicant account</Link>}</div>}
    {screen==="code" && !reset && <p className="muted">To request a new code, sign in again with your email and password.</p>}
    {isSignIn && <Link className="text-link" href="/backoffice"><T en="Staff and vendor sign-in" bn="কর্মী ও ভেন্ডর প্রবেশ"/></Link>}
    {!isSignIn && screen!=="password" && <Link className="text-link" href="/portal/sign-in">Back to sign in</Link>}
  </div></div></PublicFrame>;
}
function Empty({ text,children }: {text:string;children?:React.ReactNode}) {
  return <div className="empty"><ClipboardList size={26} aria-hidden="true"/><p>{text}</p>{children}</div>;
}
function RequestList({ rows,staff = false }: {rows:Partial<PortalRequest>[] | Record<string, unknown>[];staff?:boolean}) {
  if (!rows.length) return <Empty text={staff ? "There are no requests in this view." : "You haven’t started any requests yet."}/>;
  return <div className="table-scroll"><table><thead><tr><th>Request</th>{staff && <th>Company</th>}<th>Status</th><th>Updated</th></tr></thead><tbody>
    {(rows as (PortalRequest & {company?:string;payment_state?:string})[]).map(row=><tr key={row.id}><td><Link href={`/portal/request/${row.id}`}><strong>{titles[row.kind]}</strong><small>{reference(row.id)}</small></Link></td>
      {staff && <td>{row.company || "—"}</td>}<td><Status value={row.state} kind={row.kind}/>{row.payment_state && <small className="muted">{row.payment_state}</small>}</td><td>{dateLabel(row.updated_at)}</td></tr>)}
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
  if (account.kind==="applicant") {
    const application = await openMembershipApplication(account.id);
    const editable = application && ["draft","corrections"].includes(application.state);
    return <><Heading title="Membership application" sub="Complete your application and track its progress here."/>
      <div className="welcome"><div><h2>{application ? "Your membership application" : "Apply to join Banglacraft"}</h2><p>The total joining payment is ৳20,000.</p></div>
      <Link className="btn" href="/portal/new/membership">{application ? editable ? "Continue application" : "View application" : "Become a Member"}</Link></div>
      <section className="panel"><h2>Recent activity</h2><RequestList rows={rows.slice(0,5)}/></section></>;
  }
  const member = account.company_id ? await memberRecord(account.username) : null;
  const membershipCategory = member?.ordinary_on && (member.category==="ordinary" ? "Ordinary member" : "Associate member");
  const balance = await membershipBalance(account.company_id);
  const paid = balance?.current;
  const [pending] = balance?.member.status==="active" ? await query<{id:string}>(
    "select id from requests where company_id=$1 and kind='renewal' and state in ('payment','issuing') order by year limit 1",[account.company_id]) : [];
  const renewalHref = pending ? `/portal/request/${pending.id}` :
    balance?.member.status==="active" && balance.total && requestOpen("renewal") ? "/portal/new/renewal" : undefined;
  const popup = balance && (balance.total>0 || balance.upcoming>0 || !balance.reconciled) &&
    <DuesReminder lines={balance.lines} year={balance.year} upcoming={balance.upcoming}
      renewalHref={renewalHref} unverified={!balance.reconciled} sessionKey={await duesPopupSessionKey()}/>;
  if (portalMode()==="cash-incentive") return <><Heading title="Cash Incentive" sub={member?.name || account.name}/>{popup}
    {membershipCategory && <p>{membershipCategory}</p>}
    <div className="welcome"><div><h2>Cash Incentive Certificate</h2><p>{paid ? "Add applications to the cart and pay their charges together before review." : "Contact the Secretariat to bring your membership dues up to date before applying."}</p></div>
      {paid && <Link className="btn" href="/portal/cart">View Cash Incentive cart</Link>}{renewalHref && <Link className="btn" href={renewalHref}>Review membership dues</Link>}</div>
    <Link className="btn btn-outline" href="/portal/new/profile"><Building2 size={18}/>Update profile or authorized signature</Link>
    <section className="panel"><h2>Recent requests</h2><RequestList rows={rows.filter(row=>requestOpen(row.kind)).slice(0,5)}/></section></>;
  return <><Heading title="Member Services" sub={member?.name || account.name}/>{popup}
    <div className="welcome"><div><p className="eyebrow"><ShieldCheck size={17}/> Membership · {account.username}{membershipCategory && ` · ${membershipCategory}`}</p><h2>{paid ? "Your annual dues are current" : "Manage your annual dues"}</h2>
    <p>Confirmed balance ৳{moneyLabel(balance?.total ?? 0)}</p></div>
    <Link className="btn" href={renewalHref || "/portal/certificates"}>{renewalHref ? "Review membership dues" : "View certificates"}</Link></div>
    {balance && balance.lines.length>0 && <section className="panel"><h2>Outstanding dues by term</h2><DuesBreakdown lines={balance.lines}/></section>}
    <section className="stack"><h2>Request a service</h2>{paid ? <ServiceCards member/> : <p className="notice">{duesRequiredMessage}</p>}
    <div className="actions"><Link className="btn btn-outline" href="/portal/new/profile"><Building2 size={18}/>Update profile</Link><Link className="btn btn-outline" href="/portal/new/enquiry"><Bell size={18}/>General enquiry</Link></div></section>
    <section className="panel"><div className="section-heading"><h2>Recent requests</h2><Link className="text-link" href="/portal/requests">View all requests</Link></div><RequestList rows={rows.slice(0,5)}/></section></>;
}
async function DuesWork({account,search}: {account:Account;search:SearchParams}) {
  if (!hasRole(account,"operator","reviewer","approver","admin")) notFound();
  const role = hasRole(account,"reviewer"), approver = hasRole(account,"approver");
  const pending = await query<{id:string;serial:string;name:string;kind:string;state:string}>(`select d.id,m.serial,c.name,d.kind,d.state
    from membership_dues_changes d join memberships m on m.company_id=d.company_id join companies c on c.id=m.company_id
    where (d.state='review' and $1 and d.operator_id<>$3)
      or (d.state='approval' and $2 and d.operator_id<>$3 and d.reviewer_id<>$3)
      or (d.state in ('review','approval') and d.operator_id=$3)
    order by d.created_at limit 100`,[role,approver,account.id]);
  const date = typeof search.date==="string" ? parseFormDate(search.date) : undefined;
  const scheduled = date ? new Date(date+"T06:00:00Z") : undefined;
  const preview = scheduled ? await previewDuesReminders(scheduled) : [];
  const uncertain = await query<{serial:string;scheduled_on:string}>(`select m.serial,r.scheduled_on::text
    from membership_dues_reminders r join accounts a on a.id=r.account_id join memberships m on m.company_id=a.company_id
    where r.state='uncertain' or (r.state='sending' and r.created_at<now()-interval '15 minutes')
    order by r.scheduled_on desc limit 50`);
  return <><Heading title="Membership dues approvals"/>
    <section className="panel stack"><h2>Pending changes</h2>
      {pending.length ? <ul>{pending.map(row=><li key={row.id}><Link href={`/portal/members/${row.serial}`}>{row.name} · {row.serial}</Link> · {row.kind} · {row.state==="review" ? "Awaiting review" : "Awaiting approval"}</li>)}</ul> : <p>No pending items for your account.</p>}
    </section>
    <section className="panel stack"><h2>Preview dues reminders</h2>
      <form method="get" className="filter-bar"><label className="field"><span>Scheduled date</span><input type="date" name="date" defaultValue={date} required/></label><button className="btn">Preview recipients</button></form>
      {scheduled && (reminderWindow(scheduled) ? <><p>{preview.length} eligible members. Preview uses the balances currently recorded.</p>
        {preview.length>0 && <div className="table-scroll"><table><thead><tr><th>Member</th><th>Next term</th><th>Long overdue</th></tr></thead>
          <tbody>{preview.map(({recipient,upcoming,arrears})=><tr key={recipient.id}><th scope="row"><Link href={`/portal/members/${recipient.serial}`}>{recipient.name} · {recipient.serial}</Link></th>
            <td>৳{moneyLabel(upcoming)}</td><td>৳{moneyLabel(arrears.reduce((sum,line)=>sum+line.amount,0))}</td></tr>)}</tbody></table></div>}</> : <p>There is no scheduled reminder on this date.</p>)}
    </section>
    {uncertain.length>0 && <section className="panel"><h2>Reminders requiring delivery review</h2><ul>{uncertain.map(row=><li key={row.serial+row.scheduled_on}>
      <Link href={`/portal/members/${row.serial}`}>{row.serial}</Link> · {row.scheduled_on}</li>)}</ul></section>}
  </>;
}
async function RegisterList({ search,account }: {search:SearchParams;account:Account}) {
  const q = typeof search.q==="string" ? search.q.slice(0,100) : "";
  const page = Math.min(10000,Math.max(1,Math.floor(Number(search.page)||1)));
  const data = await members(q,page);
  return <><Heading title="Member register" sub="Find an organization by its name or four-digit member ID."/>
    {hasRole(account,"operator","reviewer","approver","admin") && <Link href="/portal/members/dues" className="text-link">Dues approvals and reminder preview</Link>}
    <section className="panel"><form className="filter-bar" method="get"><label className="field"><span>Company or member ID</span><input name="q" defaultValue={q} maxLength={100} placeholder="Search the register"/></label><button className="btn"><Search size={17}/>Search</button></form>
    {!data.length ? <Empty text="No members match this search."/> : <div className="table-scroll"><table><thead><tr><th>Member ID</th><th>Company</th><th>Category</th><th>Status</th><th>Recorded paid-through year</th></tr></thead><tbody>
      {data.map(row=><tr key={row.serial}><td><Link href={`/portal/members/${row.serial}`}>{row.serial}</Link></td><td>{row.name}</td><td>{row.category || "—"}</td><td><Status value={row.status}/></td><td>{row.paid_through ? `June ${row.paid_through}` : "—"}</td></tr>)}
    </tbody></table></div>}<Pager page={page} path={`?q=${encodeURIComponent(q)}&page=`} more={data.length===30}/></section></>;
}
async function MemberProfile({ serial,account }: {serial:string;account:Account}) {
  const row = await memberRecord(serial);
  if (!row) notFound();
  const [events,archive,receipts,balance] = await Promise.all([
    query("select a.action,a.role,a.created_at,ac.name from audit a left join accounts ac on ac.id=a.actor where a.company_id=$1 order by a.id desc limit 30",[row.company_id]),
    query("select id,kind,issued_on::text,expires_on::text from certificates where company_id=$1 and kind in ('membership','renewal') order by issued_on desc",[row.company_id]),
    query("select reference,amount,year,receipt_date::text from historical_receipts where company_id=$1 order by receipt_date desc",[row.company_id]),
    membershipBalance(row.company_id),
  ]);
  const edit = hasRole(account,"operator","admin","vendor");
  const secretary = account.office==="secretary";
  const managedCategory = row.ordinary_on && <div className="field"><span>Category</span>
    <strong>{row.category==="ordinary" ? "Ordinary" : "Associate"}</strong>
    {row.category==="associate" && <small className="muted">Ordinary from {dateLabel(row.ordinary_on)}</small>}
  </div>;
  return <><Link href="/portal/members" className="text-link">Member register</Link><Heading title={row.name} sub={`Member ${row.serial}`}><Status value={row.status}/></Heading>
    <section className="panel"><h2>Company record</h2>
    {edit ? <ActionForm operation="member" base={{serial}} label="Save member record"><div className="fields">
      <Input name="name" label="Company name" initial={row.name}/>
      {managedCategory || <FormField as="select" label="Category" name="category" defaultValue={row.category || ""}><option value="">Unverified</option><option value="ordinary">Ordinary</option><option value="associate">Associate</option></FormField>}
      <Input name="address" label="Registered address" initial={row.profile.address} required={false}/><Input name="phone" label="Phone" initial={row.profile.phone} type="tel" required={false}/>
      {secretary ? <><Input name="representative" label="Representative" initial={row.representative}/><Input name="email" label="Registered email" initial={row.email || ""} type="email" required={false}/>
      <Input name="password" label="New temporary password" type="password" autoComplete="new-password" required={false}/>
      <CheckField name="verified" defaultChecked={row.email_verified}>Registered address verified with the representative</CheckField></> :
      <><input type="hidden" name="representative" value={row.representative}/><input type="hidden" name="email" value={row.email || ""}/>{row.email_verified && <input type="hidden" name="verified" value="on"/>}
      <p>{row.representative} · {row.email || "Email unavailable"}</p></>}
    </div></ActionForm> : <><p>{row.representative} · {row.email || "Email unavailable"}{!managedCategory && ` · ${row.category || "Category unverified"}`}</p>{managedCategory}</>}
    </section>
    {balance && <MembershipDuesAdmin account={account} serial={serial} balance={balance}/>}
    {edit && <section className="panel"><h2>Authorized signature</h2>{row.signature && <p><a className="text-link" href={`/api/files/${row.signature}`}>Download current signature</a></p>}
      <ActionForm operation="member-signature" base={{serial}} label="Upload signature" multipart><FormField label="Signature image (JPEG or PNG)" type="file" name="file" accept="image/png,image/jpeg" required/></ActionForm></section>}
    <div className="content-grid record-grid"><section className="panel"><h2>Membership archive</h2>
      {archive.length===0 && receipts.length===0 && <Empty text="No historical documents or receipts recorded."/>}
      <ul className="file-list">{archive.map(cert=><li key={cert.id}><FileCheck2 size={18}/><a href={`/api/files/${cert.id}?type=certificate`}>Membership Certificate · {dateLabel(cert.issued_on)}</a></li>)}
      {receipts.map(item=><li key={item.reference}><HandCoins size={18}/><span>{item.reference} · ৳{moneyLabel(item.amount)} · {dateLabel(item.receipt_date)}</span></li>)}</ul>
    </section><section className="panel"><h2>Record activity</h2><ol className="timeline">{events.map((entry,index)=><li key={index}><time>{dateLabel(entry.created_at)}</time><strong>{entry.action}</strong><small>{entry.name} · {entry.role}</small></li>)}</ol></section></div>
  </>;
}
async function Reports({ search }: {search:SearchParams}) {
  const print = search.print==="1";
  const year = fiscalYear();
  const mode = ["calendar","custom"].includes(String(search.range)) ? String(search.range) : "fiscal";
  const calendar = Number(isoDate().slice(0,4));
  const start = (mode==="calendar" ? `${calendar}-01-01` : mode==="custom" ? reportDate(search.start) : undefined) ?? `${year-1}-07-01`;
  const end = (mode==="calendar" ? `${calendar}-12-31` : mode==="custom" ? reportDate(search.end) : undefined) ?? `${year}-06-30`;
  const [groups,services,ledger] = await report(start,end,mode==="fiscal" ? year : fiscalYear(new Date(end+"T00:00:00Z")));
  const count = (status:string) => groups.find(row=>row.status===status)?.total || 0;
  const total = (field:string) => groups.reduce((sum,row)=>sum+Number(row[field]),0);
  const period = `${displayFormDate(start)} to ${displayFormDate(end)}`;
  const href = `${reportPath}?${new URLSearchParams({range:mode,start,end})}`;
  return <div className={`report-shell${print ? " report-print" : ""}`}>
    {print && <p className="report-print-brand">Banglacraft Back Office</p>}
    <Heading title="Reports" sub={print ? period : "Membership standing, service volumes, and verified collections."}>
      <div className="report-actions">{print ? <><Link className="btn btn-outline" href={href}>Back to reports</Link><PrintReportButton/></> :
        <Link className="btn btn-outline" href={href+"&print=1"} prefetch={false}>Print / Save PDF</Link>}</div>
    </Heading>
    {!print && <ReportDirectory/>}
    {!print && <section className="panel"><ReportFilterForm><FormField as="select" label="Reporting period" name="range" defaultValue={mode}><option value="fiscal">July–June membership year</option><option value="calendar">Calendar year</option><option value="custom">Custom range</option></FormField>
      <Input name="start" label="Custom start" type="date" initial={start} required={false}/><Input name="end" label="Custom end" type="date" initial={end} required={false}/><button className="btn">Apply dates</button></ReportFilterForm>
      <p className="muted">{period}</p></section>}
    <div className="stats">{[["Active",count("active")],["Inactive",count("inactive")],["Unverified",count("unverified")],["Active with zero dues",total("paid")],["Unpaid active",total("due")],["Outstanding",`৳${moneyLabel(total("outstanding"))}`]].map(([name,value])=><div className="stat" key={name}><span>{name}</span><strong>{value}</strong></div>)}</div>
    <section className="panel"><h2>Service activity</h2>{services.length ? <div className="table-scroll"><table><thead><tr><th>Service</th><th>Received</th><th>Served</th><th>Open</th><th>Awaiting payment</th></tr></thead><tbody>
      {services.map(item=><tr key={item.kind}><td>{titles[item.kind]}</td><td>{item.received}</td><td>{item.served}</td><td>{item.open}</td><td>{item.awaiting}</td></tr>)}</tbody></table></div> : <Empty text="No service activity for this period."/>}</section>
    <section className="panel"><h2>Collections</h2>{ledger.length ? <div className="table-scroll"><table><thead><tr><th>Fee type</th><th>Channel</th><th>Gross</th><th>Refunds</th><th>Net</th></tr></thead><tbody>
      {ledger.map(item=><tr key={item.kind+item.channel}><td>{titles[item.kind]}</td><td>{item.channel}</td><td>৳{moneyLabel(item.gross)}</td><td>৳{moneyLabel(item.refunds)}</td><td>৳{moneyLabel(item.gross-item.refunds)}</td></tr>)}</tbody></table></div> : <Empty text="No verified collections for this period."/>}</section></div>;
}
function reportDate(value:unknown) {
  const date = typeof value==="string" ? parseFormDate(value) : undefined;
  return date?.startsWith("20") ? date : undefined;
}
async function Fees({ account,draftId }: {account:Account;draftId?:string}) {
  const versions = await feeVersions(account);
  const today = isoDate();
  if (draftId) {
    const draft = versions.find(version=>version.id===draftId && version.state==="draft");
    if (!draft) notFound();
    return <><Link className="text-link" href="/portal/fees">Back to fee schedule</Link>
      <Heading title="Edit fee draft"/><section className="panel">
        <FeeDraftForm id={draft.id} effective={draft.effective} minDate={today} bands={draft.bands}/>
      </section></>;
  }
  return <><Heading title="Cash Incentive fee schedule" sub="Each application uses the first published USD ceiling that covers its declared net FOB."/>
    <section className="panel"><h2>Fee versions</h2>{versions.map(version=><details className="decision-options" key={version.id}><summary>{dateLabel(version.effective)} · {version.state} · {version.bands.length} bands</summary>
      <div className="table-scroll"><table><thead><tr><th scope="col">FOB ceiling (USD)</th><th scope="col">Flat service charge (BDT)</th></tr></thead><tbody>{version.bands.map(([limit,amount])=><tr key={limit}><td>{moneyLabel(limit)}</td><td>{moneyLabel(amount)}</td></tr>)}</tbody></table></div>
      {version.state==="draft" && <div className="actions">
        <Link className="btn btn-outline" href={`/portal/fees/${version.id}`}>Edit draft</Link>
        {account.office==="secretary" && hasRole(account,"approver") && <ActionForm operation="fees" base={{id:version.id,action:"publish"}} label="Publish fee version"/>}
      </div>}</details>)}</section>
    <section className="panel"><h2>Create a fee draft</h2><FeeDraftForm effective={today}
      bands={versions.find(item=>item.state==="published" && item.effective<=today)?.bands || []}/></section></>;
}
function History() {
  return <><Heading title="Historical records" sub="Add existing office receipts or membership certificates using their original dates."/>
    <div className="content-grid"><section className="panel"><h2>Record a receipt</h2><ActionForm operation="historical" base={{kind:"receipt"}} label="Save historical receipt" multipart>
      <Input name="serial" label="Member ID"/><Input name="reference" label="Receipt reference"/><Input name="date" label="Original receipt date" type="date"/><Input name="year" label="Membership year ending in June"/><Input name="amount" label="Amount (BDT)"/>
    </ActionForm></section><section className="panel"><h2>Archive a certificate</h2><ActionForm operation="historical" base={{kind:"certificate"}} label="Save historical certificate" multipart>
      <Input name="serial" label="Member ID"/><Input name="date" label="Original issue date" type="date"/><Input name="expires" label="Expiry date" type="date"/><FormField label="Certificate PDF" type="file" name="file" accept="application/pdf" required/>
    </ActionForm></section></div></>;
}
async function Cart({ account }: {account:Account}) {
  const rows = await cashIncentiveCart(account);
  const applications = rows.map(row => ({ ...row,reference:reference(row.id) }));
  const method = checkoutMethod(undefined,"cash-incentive");
  return <><Heading title="Cash Incentive cart" sub="Banglacraft starts reviewing selected applications after payment is verified.">
    <Link className="btn" href="/portal/new/cash-incentive">Start an application</Link>
  </Heading><section className="panel">{rows.length ?
    <CashCart applications={applications} method={method} liveTest={method === "sslcommerz" && liveTestCheckout()}/> :
    <Empty text="Submitted Cash Incentive applications will appear here."/>}</section></>;
}
async function CartPayment({ account,id }: {account:Account;id:string}) {
  const { payment,applications } = await cashIncentivePayment(account,id);
  const messages:Record<string,string> = {
    credited:payment.channel === "test" ? "Test payment confirmed" : payment.gateway_test_amount ? "Live SSLCommerz test payment verified" : "Payment verified", "risk review":"Payment under review", duplicate:"Payment requires reconciliation",
    failed:"Payment did not complete", cancelled:"Payment cancelled",
  };
  const status = messages[payment.stage] || (payment.active ? "Awaiting payment confirmation" : "Checkout expired");
  const resumeUrl = payment.active && payment.stage === "started" && checkoutMethod(undefined,"cash-incentive") === "sslcommerz" ? payment.url : null;
  return <><Link className="text-link" href="/portal/cart">Back to Cash Incentive cart</Link>
    <Heading title="Cash Incentive payment" sub={reference(payment.id)}/>
    {(payment.active ||
      (payment.stage === "credited" && applications.some(row => row.state === "issuing"))) && <AwaitIssuance/>}
    <section className="panel payment-panel"><div><h2>{status}</h2><p className="amount">৳{moneyLabel(payment.gateway_test_amount ?? payment.amount)}</p>
      {payment.reference && <p className="muted">Payment reference {payment.reference}</p>}</div>
      {resumeUrl && <a href={resumeUrl} className="btn">Continue to SSLCommerz</a>}</section>
    <section className="panel"><h2>Applications in this checkout</h2><div className="stack">
      {applications.map(row => <div className="payment-row" key={row.id}>
        <div><Link className="text-link" href={`/portal/request/${row.id}`}>{reference(row.id)}</Link>
          <p className="muted">৳{moneyLabel(row.amount)} · <Status value={row.state}/></p></div>
        {row.certificate && <a className="btn btn-outline" href={`/api/files/${row.certificate}?type=certificate`}><Download size={18}/>Download certificate</a>}
      </div>)}
    </div></section></>;
}
async function TestInbox() {
  const messages = await query<{id:string;recipient:string;subject:string;body:string;reply_to:string|null;created_at:Date}>(`select id,recipient,subject,body,reply_to,created_at
    from dev_mail where subject<>'Banglacraft verification code' order by id desc limit 30`);
  return <><Heading title="Test email inbox" sub="View temporary member credentials and service emails generated during testing."/>
    <section className="panel">{messages.length ? messages.map(message => <details className="decision-options" key={message.id}>
      <summary>{message.subject}</summary><p className="muted">{message.recipient} · {dateLabel(message.created_at)}</p>
      {message.reply_to && <p className="muted">Reply-To · {message.reply_to}</p>}
      <p className="pre-line">{message.body}</p>
    </details>) : <Empty text="No test emails yet."/>}</section></>;
}
async function PublicApplication(path:string[],search:SearchParams) {
  const [,id,action] = path;
  const account = await currentGuestAccount();
  const sandboxOutcome = search["sandbox-payment"]==="unverified" ? "unverified" : sandboxPaymentOutcome(search["sandbox-payment"]);
  if (path.length>3 || (action && action!=="edit")) notFound();
  if (!id) {
    const existing = account && await openMembershipApplication(account.id);
    if (existing) {
      const suffix = existing.state==="draft" ? "/edit" :
        existing.state==="payment" && sandboxOutcome && membershipSandboxAvailable(existing.id) ? `?sandbox-payment=${sandboxOutcome}` : "";
      redirect(`/portal/application/${existing.id}${suffix}`);
    }
    redirect("/membership");
  }
  if (!account) notFound();
  const details = await requestDetails(account,id);
  const {row,assets} = details;
  if (row.kind!=="membership" || (action==="edit" && !["draft","corrections"].includes(row.state))) notFound();
  return <PublicFrame><div className="site-width page-body membership-application">{action==="edit" ? <>
    <Link className="text-link" href={`/portal/application/${row.id}`}>Back to application</Link>
    <Heading title="Membership application" sub={reference(row.id)}/>
    <CorrectionNotice details={details}/>
    <RequestForm kind="membership" id={row.id} initial={row.data} assets={assets} correction={row.state==="corrections"} publicApplication/>
  </> : <RecordView details={details} account={account} sandboxOutcome={sandboxOutcome}/>}</div></PublicFrame>;
}
async function getContent(account:Account,path:string[],search:SearchParams) {
  const [screen,id,action] = path;
  const staff = account.kind==="staff";
  if (screen==="fees" && !action && canManageCashFees(account)) return <Fees account={account} draftId={id}/>;
  if (isSuperAdmin(account)) {
    if (screen==="staff" && !action) return <StaffAccounts account={account} target={id}/>;
    notFound();
  }
  if (screen==="home" && !id && !staff) return <Home account={account}/>;
  if (screen==="dashboard" && !id && canViewReports(account)) return <BackOfficeDashboard account={account} search={search}/>;
  if (screen==="office" && !id && staff) return <Office account={account} search={search}/>;
  if (screen==="homepage" && path.length<=3 && hasRole(account,"operator")) return <HomepageDesk section={id} entry={action}/>;
  if (screen==="news" && !action && hasRole(account,"admin")) return <NewsDesk id={id}/>;
  if (screen==="test-inbox" && !id && staff && account.office==="secretary" && manualTesting()) return <TestInbox/>;
  if (screen==="reports" && canViewReports(account)) {
    if (!id) return <Reports search={search}/>;
    if (id==="request" && action && path.length===3) return <ReportRequest account={account} id={action}/>;
    if (isReportId(id) && !action) return <BackOfficeReport account={account} id={id} search={search}/>;
    notFound();
  }
  if (screen==="members" && staff) return id==="dues" ? <DuesWork account={account} search={search}/> : id ? <MemberProfile serial={id} account={account}/> : <RegisterList search={search} account={account}/>;
  if (screen==="cash-settings" && !id && hasRole(account,"admin")) {
    const percentage = await cashDeclarationThreshold();
    return <><Heading title="Cash Incentive settings" sub="Set the domestic-material threshold for new exporter declarations."/>
      <section className="panel">
        <p>{percentage===null ? "New applications use the standard exporter declaration." : `Current threshold · More than ${percentage}%`}</p>
        <ActionForm operation="cash-settings" label="Save threshold" key={percentage ?? "unset"}>
          <FormField className="fee-effective" label="Domestic-material threshold (%)"
            name="percentage" type="number" min={0} max={99} step={1} required defaultValue={percentage ?? undefined}/>
        </ActionForm>
      </section></>;
  }
  if (screen==="history" && !id && hasRole(account,"operator")) return <History/>;
  if (screen==="buyers" && account.kind==="member" && !action) {
    if (id) {
      const buyer = id==="new" ? undefined : await cashBuyer(account,id);
      return <><Link className="text-link" href="/portal/buyers">Back to saved buyers</Link>
        <Heading title={buyer ? "Edit buyer" : "Add a buyer"}/>
        <section className="panel"><CashBuyerForm buyerId={buyer?.id} initial={buyer}/></section></>;
    }
    const buyers = await cashBuyers(account);
    return <><Heading title="Saved buyers" sub="Choose from these buyers when applying for a Cash Incentive Certificate.">
      <Link className="btn" href="/portal/buyers/new">Add a buyer</Link></Heading>
      <section className="panel">{buyers.length ? <div className="stack">{buyers.map(buyer=><div className="payment-row" key={buyer.id}>
        <div><strong>{buyer.buyer}</strong><p className="muted">{buyer.bank}</p></div>
        <Link className="btn btn-outline" aria-label={`Edit ${buyer.buyer}`} href={`/portal/buyers/${buyer.id}`}>Edit</Link>
      </div>)}</div> : <Empty text="You have no saved buyers yet."/>}</section></>;
  }
  if (screen==="cart" && account.kind==="member") {
    if (!id) return <Cart account={account}/>;
    if (id==="payment" && action && path.length===3) return await CartPayment({account,id:action});
    notFound();
  }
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
  if (screen==="new" && id && !staff && requestOpen(id) && Object.hasOwn(forms,id) && (account.kind==="applicant" ? id==="membership" : id!=="membership")) {
    const balance = duesRequired(id) || id==="renewal" ? await membershipBalance(account.company_id) : null;
    if (duesRequired(id) && !balance?.current) redirect("/portal/home");
    if (id==="renewal") {
      if (balance?.member.status!=="active") redirect("/portal/home");
      const [pending] = await query<{id:string}>("select id from requests where company_id=$1 and kind='renewal' and state in ('payment','issuing') order by year limit 1",[account.company_id]);
      if (pending) redirect(`/portal/request/${pending.id}`);
      if (!balance.total) redirect("/portal/home");
    }
    const member = account.company_id ? await memberRecord(account.username) : null;
    const initial:PortalRequest["data"] = {};
    if (id==="membership") {
      const application = await openMembershipApplication(account.id);
      if (application) {
        const suffix = ["draft","corrections"].includes(application.state) ? "/edit" : "";
        redirect(`/portal/request/${application.id}${suffix}`);
      }
      Object.assign(initial,{ email:account.email || "", representative:account.name === account.email ? "" : account.name });
    }
    if (id==="enquiry") Object.assign(initial,{ email:account.email || "",name:account.name });
    if (id==="noc") initial.nocMode = nocAttachmentApplication;
    if (member) {
      if (["cash-incentive","origin","noc"].includes(id)) Object.assign(initial,{ exporter:member.name,exporterAddress:member.profile.address || "" });
      if (id==="profile") Object.assign(initial,{ company:member.name,representative:account.name,email:account.email || "",phone:member.profile.phone || "",address:member.profile.address || "",title:member.profile.title || "" });
      if (id==="letter") Object.assign(initial,{ representative:account.name,title:member.profile.title || "" });
    }
    const [threshold,cashBands,buyers] = id==="cash-incentive"
      ? await Promise.all([cashDeclarationThreshold(),cashFeeBands(),cashBuyers(account)])
      : [null,[],[]];
    const fee = gatewayCertificateFees.get(id);
    return <><Heading title={titles[id]} sub={id==="enquiry" ? officeAddress : fee
      ? `Service Charge BDT ${fee}`
      : "Complete the required fields and save your progress at any time."}/><RequestForm kind={id} initial={initial} declarationThreshold={threshold} cashBands={cashBands} buyers={buyers} renewalDues={balance?.lines}/></>;
  }
  if (screen==="request" && id && (!action || action==="edit")) {
    const details = await requestDetails(account,id);
    const {row,limited} = details;
    if (action==="edit") {
      const mayEdit = staff ? !limited && row.state!=="approver" && stageFor(account,row) :
        (row.kind!=="membership" || account.kind==="applicant") && requestOpen(row.kind) && ["draft","corrections"].includes(row.state);
      if (!mayEdit) notFound();
      const balance = !staff && (duesRequired(row.kind) || row.kind==="renewal") ? await membershipBalance(account.company_id) : null;
      if (!staff && duesRequired(row.kind) && !balance?.current) redirect("/portal/home");
      if (row.kind==="renewal" && !staff && (!balance?.total || balance.member.status!=="active")) redirect("/portal/home");
      const [threshold,cashBands,buyers] = row.kind==="cash-incentive" && !staff
        ? await Promise.all([cashDeclarationThreshold(),cashFeeBands(row.summary.pricedFob ? String(row.summary.feeVersion) : undefined),cashBuyers(account)])
        : [null,[],[]];
      return <><Link className="text-link" href={`/portal/request/${row.id}`}>Back to request</Link><Heading title={titles[row.kind]} sub={reference(row.id)}/>
        {!staff && <CorrectionNotice details={details}/>}
        {row.kind==="enquiry" && !staff && <p className="muted">{officeAddress}</p>}
        <RequestForm kind={row.kind} id={row.id} initial={row.data} assets={details.assets} staff={staff} correction={row.state==="corrections"} declarationThreshold={threshold} cashBands={cashBands} buyers={buyers} renewalDues={balance?.lines}/></>;
    }
    return <RecordView details={details} account={account}/>;
  }
  if (screen==="payment") {
    if (!id || id==="status") return <Heading title="Payment status unavailable" sub="Open your request to see the latest verified payment status."/>;
    const { row } = await requestDetails(account,id);
    return <><Heading title="Payment status" sub="Check the request for the latest verified result."/><div className="panel">
      <LiveRequestStatus id={row.id} state={row.state}/><Status value={row.state}/><p>Request {reference(row.id)} · ৳{moneyLabel(row.amount)}</p><Link className="btn" href={`/portal/request/${row.id}`}>View request</Link></div></>;
  }
  notFound();
}
export default async function Portal({ params,searchParams }: {params:Promise<{path?:string[]}>;searchParams:Promise<SearchParams>}) {
  const [{ path = [] },search,session] = await Promise.all([params,searchParams,currentAccount()]);
  const account = session && portalAccountAllowed(session) ? session : undefined;
  const [screen] = path;
  if (screen==="application") {
    try { return await PublicApplication(path,search); }
    catch(error) { if (error instanceof InputError && [403,404].includes(error.status)) notFound(); throw error; }
  }
  if (!screen) redirect(account ? accountHome(account) : "/portal/sign-in");
  if (["sign-in","register","recover","code","password"].includes(screen)) {
    if (screen==="password" && !account) redirect("/portal/sign-in");
    if (screen!=="password" && account) redirect(accountHome(account));
    const reset = search.reset==="1";
    const testCode = screen==="code" ? await manualVerificationCode(reset) : undefined;
    return <AuthPage screen={screen} reset={reset} passwordMinimum={minimumPasswordLength(account?.kind)} testCode={testCode}/>;
  }
  if (!account) redirect(["dashboard","office","members","reports","fees","history","staff","test-inbox","news","homepage"].includes(screen) ? "/backoffice" : "/portal/sign-in");
  if (account.must_change) redirect("/portal/password");
  let content;
  try { content = await getContent(account,path,search); }
  catch (error) { if (error instanceof InputError && [403,404].includes(error.status)) notFound(); throw error; }
  return <Workspace account={account} section={screen==="request" ? account.kind==="staff" ? "office" : "requests" : screen}>{content}</Workspace>;
}
