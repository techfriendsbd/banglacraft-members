import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, Download, Printer } from "lucide-react";
import type { ReactNode } from "react";
import {
  correctionsReport, issuedDocuments, memberCollections, monthlyCollections, paymentExceptions,
  pendingRequests, reportRequest, reportWindow, serviceVolumes,
} from "../../lib/back-office-reports";
import { moneyLabel, statuses, titles } from "../../lib/catalog";
import { InputError, type Account, isoDate, reference, restricted } from "../../lib/db";
import { displayFormDate } from "../../lib/field-validation";
import { outstandingDues } from "../../lib/membership-dues";
import { requestAccess } from "../../lib/read-model";
import {
  backOfficeReports, collectionSorts, membershipStatuses, paymentChannels, paymentIssues, pendingGroups,
  reportFilters, reportPageSize, reportPath, type ReportFilters, type ReportId, type ReportSearch,
} from "../../lib/report-filters";
import { FormField } from "./form-validation";
import { ReportFilterForm } from "./forms";
import { PrintReportButton } from "./report-print-button";
import { Heading } from "./workspace";

export { PrintReportButton };

const descriptions:Record<ReportId,string> = {
  pending:"Open requests by the step they are waiting on.",
  payments:"SSLCommerz and office cash items that need reconciliation.",
  dues:"Outstanding dues by member and membership year ending in June.",
  corrections:"Latest correction request and member response for each returned application.",
  services:"Counts by event date and median elapsed days for requests issued in the period.",
  documents:"Issued certificates, letters, and historical documents.",
  monthly:"Net collections by month after refunds.",
  members:"Net collections by registered member after refunds.",
};

const monthLabel = new Intl.DateTimeFormat("en-GB",{month:"long",year:"numeric",timeZone:"UTC"});
const amount = (value:string|number) => `৳${moneyLabel(Number(value))}`;
const date = (value:string|null) => value ? displayFormDate(value) : "—";
const days = (value:number|null) => value===null ? "—" : moneyLabel(Math.round(value*10)/10);
const serviceName = (kind:string) => titles[kind] ?? kind;
const stateName = (state:string) => state==="corrections" ? "Awaiting member corrections" :
  pendingGroups[state] ?? statuses[state] ?? state;

function RequestLink({ id }: {id:string}) {
  return <Link href={`${reportPath}/request/${id}`} prefetch={false}>{reference(id)}</Link>;
}

function Member({ serial,company }: {serial:string|null; company:string|null}) {
  return <>{company || "—"}{serial && <small><Link href={`/portal/members/${serial}`} prefetch={false}>Member {serial}</Link></small>}</>;
}

export function ReportDirectory() {
  return <nav aria-label="Back Office reports" className="report-directory">
    {Object.entries(backOfficeReports).map(([id,title])=>
      <Link className="panel" key={id} href={`${reportPath}/${id}`} prefetch={false}>{title}<ArrowRight size={17} aria-hidden="true"/></Link>)}
  </nav>;
}

function ReportSelect({ name,label,options,value,all }: {
  name:string; label:string; options:Record<string,string>; value:string; all?:string;
}) {
  return <FormField as="select" name={name} label={label} defaultValue={value}>
    {all && <option value="">{all}</option>}
    {Object.entries(options).map(([key,text])=><option key={key} value={key}>{text}</option>)}
  </FormField>;
}

const documents = Object.fromEntries(["membership","renewal","cash-incentive","letter","origin","noc"].map(kind=>[kind,titles[kind]]));
const correctionOptions = {pending:"Awaiting member",all:"All returned requests"};
const repeatedOptions = {"1":"Returned more than once"};

function filterFields(id:ReportId, f:ReportFilters) {
  return <>
    {id!=="dues" && <><FormField name="start" label={id==="pending" ? "Stage entered from" : "From"} type="date" defaultValue={f.start}/>
      <FormField name="end" label={id==="pending" ? "Stage entered through" : "Through"} type="date" defaultValue={f.end}/></>}
    {["pending","corrections","services","documents"].includes(id) &&
      <ReportSelect name="service" label="Service" options={id==="documents" ? documents : titles} value={f.service} all="All services"/>}
    {id==="pending" && <ReportSelect name="stage" label="Waiting on" options={pendingGroups} value={f.stage} all="All steps"/>}
    {id==="payments" && <>
      <ReportSelect name="issue" label="Exception" options={paymentIssues} value={f.issue} all="All exceptions"/>
      <ReportSelect name="channel" label="Channel" options={paymentChannels} value={f.channel} all="All channels"/>
      <FormField name="q" label="Payment reference" defaultValue={f.q} maxLength={120} type="search"/>
    </>}
    {["dues","documents","members"].includes(id) &&
      <FormField name="member" label="Member ID" inputMode="numeric" maxLength={4} pattern="[0-9০-৯]{0,4}" defaultValue={f.member}/>}
    {id==="dues" && <ReportSelect name="status" label="Membership status" options={membershipStatuses} value={f.status} all="All statuses"/>}
    {id==="corrections" && <>
      <ReportSelect name="corrections" label="Response status" options={correctionOptions} value={f.corrections}/>
      <ReportSelect name="repeated" label="Number of returns" options={repeatedOptions} value={f.repeated ? "1" : ""} all="Any number"/>
    </>}
    {id==="documents" && <FormField name="q" label="Document serial" defaultValue={f.q} maxLength={120} type="search"/>}
    {id==="members" && <>
      <FormField name="q" label="Company" defaultValue={f.q} maxLength={120} type="search"/>
      <ReportSelect name="sort" label="Sort by" options={collectionSorts} value={f.sort}/>
    </>}
  </>;
}

function filterSummary(id:ReportId, f:ReportFilters) {
  const period = f.start && f.end ? `${date(f.start)} to ${date(f.end)}` :
    f.start ? `From ${date(f.start)}` : f.end ? `Through ${date(f.end)}` : "";
  return [
    id==="dues" ? `As of ${date(isoDate())}` : period,
    f.service && serviceName(f.service),f.stage && pendingGroups[f.stage],
    f.channel && paymentChannels[f.channel],
    f.issue && paymentIssues[f.issue],
    f.status && membershipStatuses[f.status],
    f.member && `Member ID ${f.member}`,f.q,
    id==="corrections" && correctionOptions[f.corrections],f.repeated && repeatedOptions["1"],
    id==="members" && collectionSorts[f.sort],
  ].filter(Boolean).join(" · ");
}

type TableData = { columns:string[]; rows: {id:string; cells:ReactNode[]}[]; note?:string; numeric?:number[] };
const collectionColumns = ["Service charges (BDT)","Membership fees (BDT)","Net total (BDT)"];
const collectionCells = (item:{services:string;fees:string;total:string}) => [amount(item.services),amount(item.fees),amount(item.total)];

async function reportTable(id:ReportId, f:ReportFilters, account:Account):Promise<TableData> {
  switch (id) {
    case "pending": {
      const requests = await pendingRequests(f);
      return {columns:["Waiting on","Request","Member or company","Stage entered","Days waiting"],numeric:[4],
        note:"Older requests without a recorded handoff use the last available request date.",
        rows:requests.map(row=>({id:row.id,cells:[stateName(row.stage),<><RequestLink id={row.id}/><small>{serviceName(row.kind)}</small></>,
          <Member serial={row.member} company={row.company}/>,date(row.since),row.days]}))};
    }
    case "payments": {
      const payments = await paymentExceptions(f);
      return {columns:["Payment reference","Exception","Channel","Amount (BDT)","Date","Member or company","Requests"],numeric:[3],
        rows:payments.map(row=>({id:row.id,cells:[<>{row.reference}{row.test && <small>Test payment</small>}</>,
          paymentIssues[row.issue],paymentChannels[row.channel],
          amount(row.amount),date(row.day),<Member serial={row.member} company={row.company}/>,
          row.dues_receipt ? <Link href="/portal/members/dues" prefetch={false}>Dues approvals</Link> : row.requests.length
            ? <ul className="report-request-links">{row.requests.map(request=><li key={request}><RequestLink id={request}/></li>)}</ul> : "—"]}))};
    }
    case "dues": {
      const members = await outstandingDues(f.member,f.status,...reportWindow(f));
      return {columns:["Member ID","Company","Status","Years due","Amount due (BDT)","Renewal or settlement"],numeric:[4],
        rows:members.map(row=>({id:row.serial,cells:[<Link href={`/portal/members/${row.serial}`} prefetch={false}>{row.serial}</Link>,
          row.company,membershipStatuses[row.status] ?? row.status,row.years.join(", "),amount(row.due),
          row.request_id ? <>{row.renewal_stage}<small><RequestLink id={row.request_id}/></small></> : row.renewal_stage || "—"]}))};
    }
    case "corrections": {
      const requests = await correctionsReport(f);
      return {columns:["Request","Member or company","Correction reason","Returned","Member response","Days waiting","Times returned"],numeric:[5,6],
        rows:requests.map(row=>({id:row.id,cells:[<><RequestLink id={row.id}/><small>{serviceName(row.kind)}</small></>,
          <Member serial={row.member} company={row.company}/>,row.reason || "—",date(row.returned),
          row.awaiting ? "Awaiting member" : row.response ? date(row.response) : "—",days(row.days),row.times]}))};
    }
    case "services": {
      const services = await serviceVolumes(f);
      return {columns:["Service","Received","Issued","Declined","Turnaround","Operator","Reviewer","Approver"],numeric:[1,2,3,4,5,6,7],
        note:"Turnaround and stage medians are in days for issued requests. Issued counts use the document issue date.",
        rows:services.map(row=>({id:row.kind,cells:[serviceName(row.kind),row.received,row.issued,row.declined,
          days(row.turnaround),days(row.operator),days(row.reviewer),days(row.approver)]}))};
    }
    case "documents": {
      const records = await issuedDocuments(f);
      return {columns:["Document serial","Service","Member or company","Issued","Issuing officer","PDF"],
        rows:records.map(row=>({id:row.id,cells:[row.serial,<>{serviceName(row.kind)}{row.historical && <small>Historical</small>}</>,
          <Member serial={row.member} company={row.company}/>,date(row.issued),row.officer || "—",
          restricted(account,row.kind) ? "—" : <a href={`/api/files/${row.id}?type=certificate`}>Download PDF</a>]}))};
    }
    case "monthly": {
      const months = await monthlyCollections(f);
      return {columns:["Month",...collectionColumns],numeric:[1,2,3],
        rows:months.map(row=>({id:row.month,cells:[monthLabel.format(new Date(row.month)),...collectionCells(row)]}))};
    }
    case "members": {
      const members = await memberCollections(f);
      return {columns:["Member ID","Company",...collectionColumns],numeric:[2,3,4],
        note:"Monthly collections also include payments from applicants without a member ID.",
        rows:members.map(row=>({id:row.member,cells:[<Link href={`/portal/members/${row.member}`} prefetch={false}>{row.member}</Link>,
          row.company,...collectionCells(row)]}))};
    }
  }
}

export async function BackOfficeReport({ account,id,search }: {account:Account;id:ReportId;search:ReportSearch}) {
  const f = reportFilters(id,search);
  const {columns,rows,note,numeric} = await reportTable(id,f,account);
  const more = !f.print && rows.length>reportPageSize;
  const visible = f.print ? rows : rows.slice(0,reportPageSize);
  const path = `${reportPath}/${id}`;
  const params = new URLSearchParams();
  for (const [key,value] of Object.entries(search)) {
    if (typeof value==="string" && value && key!=="page" && key!=="print") params.set(key,value);
  }
  const url = (key:string,value:string) => {
    const next = new URLSearchParams(params);
    next.set(key,value);
    return `${path}?${next}`;
  };
  const reportUrl = params.size ? `${path}?${params}` : path;
  const summary = filterSummary(id,f);

  return <div className={`report-shell${f.print ? " report-print" : ""}`}>
    {f.print ? <p className="report-print-brand">Banglacraft Back Office</p> :
      <Link className="text-link report-back" href={reportPath}>All reports</Link>}
    <Heading title={backOfficeReports[id]} sub={descriptions[id]}>
      <div className="report-actions">
        {f.print ? <><Link className="btn btn-outline" href={reportUrl}>Back to report</Link><PrintReportButton/></> : <>
          {id==="dues" && <a className="btn btn-outline" href={`/api/reports/dues?${new URLSearchParams({member:f.member,status:f.status})}`}>
            <Download size={18} aria-hidden="true"/>Export CSV</a>}
          <Link className="btn btn-outline" href={url("print","1")} prefetch={false}><Printer size={18} aria-hidden="true"/>Print / Save PDF</Link>
        </>}
      </div>
    </Heading>
    {!f.print && <section className="panel report-filter" aria-label="Report filters">
      <ReportFilterForm dateRange>{filterFields(id,f)}<button className="btn">Apply filters</button>
        <Link className="btn btn-outline" href={path}>Clear</Link>
      </ReportFilterForm>
    </section>}
    <section className="panel report-results" aria-label="Report results">
      {summary && <p className="muted report-criteria">{summary}</p>}
      {note && <p className="muted report-note">{note}</p>}
      {visible.length ? <div className="table-scroll"><table>
        <thead><tr>{columns.map((column,index)=><th key={column} scope="col" className={numeric?.includes(index) ? "report-number" : undefined}>{column}</th>)}</tr></thead>
        <tbody>{visible.map(row=><tr key={row.id}>{row.cells.map((cell,index)=>
          <td key={columns[index]} className={numeric?.includes(index) ? "report-number" : undefined}>{cell}</td>)}</tr>)}</tbody>
      </table></div> : <p>No results for these filters.</p>}
      {!f.print && (f.page>1 || more) && <nav className="pager report-pager" aria-label="Report pages">
        {f.page>1 && <Link className="btn btn-outline" href={url("page",String(f.page-1))} rel="prev">Previous page</Link>}
        <span>Page {f.page}</span>
        {more && <Link className="btn btn-outline" href={url("page",String(f.page+1))} rel="next">Next page</Link>}
      </nav>}
    </section>
  </div>;
}

export async function ReportRequest({ account,id }: {account:Account;id:string}) {
  if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)) notFound();
  const request = await reportRequest(id);
  if (!request) notFound();
  let openRecord = true;
  try { await requestAccess(account,id); }
  catch (error) {
    if (!(error instanceof InputError) || error.status!==404) throw error;
    openRecord = false;
  }
  return <div className="report-shell">
    <Link className="text-link" href={reportPath}>All reports</Link>
    <Heading title={reference(id)} sub={serviceName(request.kind)}>
      {openRecord && <Link className="btn" href={`/portal/request/${id}`}>Open request record</Link>}
    </Heading>
    <section className="panel" aria-label="Request summary"><dl className="report-request-summary">
      <div><dt>Member or company</dt><dd><Member serial={request.member} company={request.company}/></dd></div>
      <div><dt>Current stage</dt><dd>{stateName(request.stage)}</dd></div>
      <div><dt>Stage entered</dt><dd>{date(request.since)}</dd></div>
      <div><dt>Amount</dt><dd>{amount(request.amount)}</dd></div>
    </dl></section>
  </div>;
}
