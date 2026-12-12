import type { CSSProperties, ReactNode } from "react";
import Link from "next/link";
import { ArrowRight, ArrowUpRight, CalendarDays, ClipboardList, HandCoins, Wallet, TriangleAlert } from "lucide-react";
import { collectionPeriodTotals, memberCollections, monthlyCollections, paymentExceptionTotals, pendingRequestAges, serviceVolumes } from "../../lib/back-office-reports";
import { moneyLabel, titles } from "../../lib/catalog";
import { isoDate, reference, type Account } from "../../lib/db";
import { parseFormDate } from "../../lib/field-validation";
import { outstandingDuesByYear } from "../../lib/membership-dues";
import { officeQueue, officeQueueRoles } from "../../lib/read-model";
import { paymentIssues, pendingGroups, reportFilters, reportPath, type ReportId, type ReportSearch } from "../../lib/report-filters";
import { Status } from "./common";
import { ExceptionChart } from "./dashboard-exceptions";
import { FormField } from "./form-validation";
import { ReportFilterForm } from "./forms";
import { Heading } from "./workspace";
import "./back-office-dashboard.css";

const dashboardPath = "/portal/dashboard";
const count = (value:number) => moneyLabel(value);
const taka = (value:string|number) => `৳${moneyLabel(Number(value))}`;
const serviceName = (kind:string) => titles[kind] || kind;
const dateObject = (day:string) => new Date(`${day}T00:00:00Z`);
const dateFormat = new Intl.DateTimeFormat("en-GB",{day:"numeric",month:"short",year:"numeric",timeZone:"UTC"});
const monthFormat = new Intl.DateTimeFormat("en-GB",{month:"short",timeZone:"UTC"});
const monthYearFormat = new Intl.DateTimeFormat("en-GB",{month:"long",year:"numeric",timeZone:"UTC"});
const compactAmount = new Intl.NumberFormat("en-BD",{notation:"compact",maximumFractionDigits:1});

function dashboardReport(id:ReportId,params:Record<string,string> = {}) {
  const query = new URLSearchParams(params).toString();
  return `${reportPath}/${id}${query ? "?" + query : ""}`;
}

function monthStart(day:string,offset:number) {
  const date = dateObject(day);
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth()+offset);
  return date.toISOString().slice(0,10);
}

function monthEnd(day:string) {
  const date = dateObject(day);
  date.setUTCMonth(date.getUTCMonth()+1,0);
  return date.toISOString().slice(0,10);
}

function ChartPanel({ title,caption,href,linkLabel="View report",children,className="" }: {
  title:string; caption?:string; href:string; linkLabel?:string; children:ReactNode; className?:string;
}) {
  return <section className={`panel dashboard-chart ${className}`}>
    <header className="dashboard-chart-head">
      <div><h3>{title}</h3>{caption && <p>{caption}</p>}</div>
      <Link href={href} prefetch={false} className="dashboard-report-link" aria-label={`${linkLabel} for ${title}`}>
        {linkLabel}<ArrowUpRight size={15} aria-hidden="true"/>
      </Link>
    </header>
    {children}
  </section>;
}

type Key = {label:string; tone:string};
function Legend({ keys }: {keys:Key[]}) {
  return <ul className="dashboard-legend" aria-label="Chart legend">
    {keys.map(({label,tone})=><li key={label}><span className={`dashboard-key ${tone}`} aria-hidden="true"/>{label}</li>)}
  </ul>;
}

const ageKeys = [
  {label:"0–2 days",tone:"tone-mint"},{label:"3–7 days",tone:"tone-forest"},
  {label:"8–14 days",tone:"tone-gold"},{label:"15+ days",tone:"tone-rust"},
];
const collectionsKeys = [{label:"Service charges",tone:"tone-forest"},{label:"Membership fees",tone:"tone-gold"}];
const workflowStages = ["operator","reviewer","approver","issuing","corrections","payment"];
const stageRoles:Record<string,string> = {
  operator:"Operator intake",reviewer:"Reviewer verification",approver:"Approver decisions",
};
const queueTitles:Record<string,string> = {
  operator:"Operator queue",reviewer:"Reviewer queue",approver:"Approver queue",
};

type AgeRow = { stage:string; values:number[]; total:number };
function AgeChart({ rows,roles }: {rows:AgeRow[];roles:string[]}) {
  const maximum = Math.max(1,...rows.map(row=>row.total));
  return <>
    <Legend keys={ageKeys}/>
    <ul className="dashboard-age-list">
      {rows.map(row=>{
        const label = pendingGroups[row.stage];
        const description = row.values.map((value,index)=>`${ageKeys[index].label}, ${value}`).join("; ");
        return <li key={row.stage} className={row.stage==="corrections" ? "dashboard-age-divider" : undefined}>
          <Link href={dashboardReport("pending",{stage:row.stage})} prefetch={false} className="dashboard-age-row"
            aria-label={`${label}, ${row.total} waiting. ${roles.includes(row.stage) ? "Your role. " : ""}${description}`}>
            <span>{label}{roles.includes(row.stage) && <span className="dashboard-own-stage" title="Your role"/>}</span>
            <span className="dashboard-track" aria-hidden="true">
              {row.values.map((value,index)=><span key={ageKeys[index].label} className={`dashboard-fill ${ageKeys[index].tone}`}
                title={`${ageKeys[index].label} · ${count(value)}`} style={{width:`${value/maximum*100}%`}}/>)}
            </span>
            <strong>{count(row.total)}</strong>
          </Link>
        </li>;
      })}
    </ul>
  </>;
}

function RoleQueue({roles,rows}: {roles:string[];rows:Awaited<ReturnType<typeof officeQueue>>}) {
  const label = roles.length===1 ? queueTitles[roles[0]] : "Your work queue";
  const total = rows[0]?.queue_total ?? 0;
  return <section className={rows.length ? "dashboard-queue" : "dashboard-queue dashboard-queue-clear"} aria-label={label}>
    <div className="dashboard-queue-intro">
      <h3>{label}</h3>
      <p>{total ? `${count(total)} ${total===1 ? "request" : "requests"} in your queue` : "Your queue is clear"}</p>
      {roles.length>1 && <p className="dashboard-queue-roles">{roles.map(role=>stageRoles[role]).join(" · ")}</p>}
      <Link href="/portal/office" className="dashboard-queue-link">Open work queue<ArrowRight size={17} aria-hidden="true"/></Link>
    </div>
    {rows.length>0 && <ul className="dashboard-queue-items" aria-label="Recently updated requests in your queue">
      {rows.map(row=><li key={row.id}><Link href={`/portal/request/${row.id}`} prefetch={false}>
        <span><strong>{serviceName(row.kind)}</strong><small>{reference(row.id)}{row.company && ` · ${row.company}`}</small></span>
        <span className="dashboard-queue-status">{paymentIssues[row.payment_state] ?? <Status value={row.state} kind={row.kind}/>}</span>
        <ArrowRight size={15} aria-hidden="true"/>
      </Link></li>)}
    </ul>}
  </section>;
}

type CollectionsRow = {services:string; fees:string; total:string};
function CollectionMarks({ item,direction,scale }: {item:CollectionsRow;direction:"positive"|"negative";scale:number}) {
  return ([item.services,item.fees]).map((amount,index)=>{
    const value = Number(amount);
    const size = direction==="positive" ? Math.max(value,0) : Math.max(-value,0);
    if (!size) return null;
    return <span key={collectionsKeys[index].label} className={`dashboard-fill ${collectionsKeys[index].tone}`}
      style={{"--mark-size":`${size/scale*100}%`} as CSSProperties}/>;
  });
}

function collectionScale(items:CollectionsRow[]) {
  const positive = Math.max(0,...items.map(item=>Math.max(0,Number(item.services))+Math.max(0,Number(item.fees))));
  const negative = Math.max(0,...items.map(item=>Math.max(0,-Number(item.services))+Math.max(0,-Number(item.fees))));
  return {positive,negative};
}

function roundedAxis(value:number) {
  if (value===0) return 0;
  const base = Math.pow(10,Math.floor(Math.log10(value)));
  return ([1,2,2.5,5,10].find(step=>step*base>=value) ?? 10)*base;
}

function MonthlyChart({ rows,start,end }: {rows:(CollectionsRow & {month:string})[];start:string;end:string}) {
  const ordered = [...rows].reverse();
  const extent = collectionScale(ordered);
  if (!extent.positive && !extent.negative) return <p className="dashboard-empty">No net collections in this period.</p>;
  const positive = roundedAxis(extent.positive);
  const negative = roundedAxis(extent.negative);
  const balance = positive / (positive+negative);
  const ticks = [
    ...(positive ? [{value:positive,top:0},{value:positive/2,top:balance*50}] : []),
    {value:0,top:balance*100},
    ...(negative ? [{value:-negative,top:100}] : []),
  ];
  return <>
    <Legend keys={collectionsKeys}/>
    <div className="dashboard-month-scroll">
      <div className="dashboard-month-chart" style={{"--months":ordered.length,"--zero":`${balance*100}%`} as CSSProperties}>
        <div className="dashboard-month-ticks" aria-hidden="true">
          {ticks.map(({value,top})=><span key={value} className={value===0 ? "dashboard-zero-tick" : undefined} style={{top:`${top}%`}}>{compactAmount.format(value)}</span>)}
        </div>
        <div className="dashboard-month-bars">
          {ordered.map(item=>{
            const month = dateObject(item.month);
            const last = monthEnd(item.month);
            const label = monthYearFormat.format(month);
            const description = `${label}. Service charges ${taka(item.services)}. Membership fees ${taka(item.fees)}. Net collections ${taka(item.total)}.`;
            return <Link key={item.month} className="dashboard-month" prefetch={false}
              href={dashboardReport("monthly",{start:item.month>start ? item.month : start,end:last<end ? last : end})}
              aria-label={description}>
              <span className="dashboard-month-values" aria-hidden="true">
                <span className="dashboard-month-positive"><CollectionMarks item={item} direction="positive" scale={positive || 1}/></span>
                <span className="dashboard-month-negative"><CollectionMarks item={item} direction="negative" scale={negative || 1}/></span>
              </span>
              <span className="dashboard-month-label" aria-hidden="true">{monthFormat.format(month)}<small>{month.getUTCFullYear()}</small></span>
              <span className="dashboard-month-detail" aria-hidden="true"><strong>{label}</strong><span>Service charges <b>{taka(item.services)}</b></span>
                <span>Membership fees <b>{taka(item.fees)}</b></span><span>Net collections <b>{taka(item.total)}</b></span></span>
            </Link>;
          })}
        </div>
      </div>
    </div>
  </>;
}

const volumeKeys = [
  {key:"received",label:"Received",tone:"tone-mint"},{key:"issued",label:"Issued",tone:"tone-forest"},{key:"declined",label:"Declined",tone:"tone-rust"},
] as const;
const durationKeys = [
  {key:"operator",label:"Operator",tone:"tone-forest"},{key:"reviewer",label:"Reviewer",tone:"tone-gold"},{key:"approver",label:"Approver",tone:"tone-rust"},
] as const;
const elapsed = (days:number|null) => days===null ? "—" : `${moneyLabel(Math.round(days*10)/10)}d`;
type ServiceVolume = Awaited<ReturnType<typeof serviceVolumes>>[number];
type Period = {start:string;end:string};

function VolumeChart({ rows,period }: {rows:ServiceVolume[];period:Period}) {
  const maximum = Math.max(1,...rows.map(row=>Math.max(row.received,row.issued,row.declined)));
  if (!rows.length) return <p className="dashboard-empty">No service activity in this period.</p>;
  return <><Legend keys={[...volumeKeys]}/>
    <ul className="dashboard-volume-list">
      {rows.map(row=><li key={row.kind}><Link href={dashboardReport("services",{...period,service:row.kind})} prefetch={false} className="dashboard-volume-row">
        <strong>{serviceName(row.kind)}</strong>
        <span className="dashboard-volume-measures">
          {volumeKeys.map(({key,label,tone})=><span className="dashboard-volume-measure" key={key}>
            <span className="visually-hidden">{label}</span><span className="dashboard-track" aria-hidden="true">
              <span className={`dashboard-fill ${tone}`} style={{width:`${row[key]/maximum*100}%`}}/>
            </span><span>{count(row[key])}</span>
          </span>)}
        </span>
      </Link></li>)}
    </ul>
  </>;
}

function DurationChart({ rows,period }: {rows:ServiceVolume[];period:Period}) {
  const measured = rows.filter(row=>row.turnaround!==null);
  const maximum = Math.max(1,...measured.flatMap(row=>durationKeys.map(({key})=>row[key] ?? 0)));
  if (!measured.length) return <p className="dashboard-empty">No turnaround recorded for documents issued in this period.</p>;
  return <>
    <Legend keys={[...durationKeys]}/>
    <table className="dashboard-duration-table">
      <thead><tr><th scope="col">Service</th><th scope="col">Median days by stage</th><th scope="col">Overall</th></tr></thead>
      <tbody>{measured.map(row=><tr key={row.kind}>
        <th scope="row"><Link href={dashboardReport("services",{...period,service:row.kind})} prefetch={false}>{serviceName(row.kind)}</Link></th>
        <td><div className="dashboard-stage-dots">
          {durationKeys.map(({key,label,tone})=><span key={key} className="dashboard-stage-dot-row" title={`${label} ${elapsed(row[key])}`}>
            <span className="dashboard-dot-track" aria-hidden="true">{row[key]!==null && <span className={tone} style={{left:`${row[key]/maximum*100}%`}}/>}</span>
            <span className="visually-hidden">{label} </span><span>{elapsed(row[key])}</span>
          </span>)}
        </div></td>
        <td><strong>{elapsed(row.turnaround)}</strong></td>
      </tr>)}</tbody>
    </table>
  </>;
}

function MemberChart({ rows,period }: {rows:(CollectionsRow & {member:string;company:string})[];period:Period}) {
  if (!rows.length) return <p className="dashboard-empty">No member collections in this period.</p>;
  const {positive,negative} = collectionScale(rows);
  const markExtent = positive+negative || 1;
  return <><Legend keys={collectionsKeys}/>
    <ol className="dashboard-member-list">
      {rows.map(row=><li key={row.member}><Link href={dashboardReport("members",{...period,member:row.member})} prefetch={false}
        className="dashboard-member-row" aria-label={`${row.company}, member ${row.member}. Service charges ${taka(row.services)}. Membership fees ${taka(row.fees)}. Net ${taka(row.total)}.`}>
        <span><strong>{row.company}</strong><small>Member {row.member}</small></span>
        <span className="dashboard-member-bar">
          <span className="dashboard-member-track" title={`Service charges ${taka(row.services)} · Membership fees ${taka(row.fees)}`} aria-hidden="true">
            {negative>0 && <span className="dashboard-member-negative" style={{width:`${negative/markExtent*100}%`}}>
              <CollectionMarks item={row} direction="negative" scale={negative}/>
            </span>}
            <span className="dashboard-member-positive" style={{width:`${positive/markExtent*100}%`}}>
              <CollectionMarks item={row} direction="positive" scale={positive || 1}/>
            </span>
          </span>
          <strong>{taka(row.total)}</strong>
        </span>
      </Link></li>)}
    </ol>
  </>;
}

function DuesChart({ rows }: {rows:{year:number|null; due:string; members:number}[]}) {
  const years = rows.filter(row=>row.year!==null);
  if (!years.length) return <p className="dashboard-empty">No outstanding dues recorded.</p>;
  const maximum = Math.max(1,...years.map(row=>Number(row.due)));
  return <ul className="dashboard-dues-list">
    {years.map(row=><li key={row.year} className="dashboard-amount-row">
      <span>June {row.year}<small>{count(row.members)} {row.members===1 ? "member" : "members"}</small></span>
      <strong>{taka(row.due)}</strong>
      <span className="dashboard-track" aria-hidden="true"><span className="dashboard-fill tone-forest" style={{width:`${Number(row.due)/maximum*100}%`}}/></span>
    </li>)}
  </ul>;
}

export async function BackOfficeDashboard({ account,search }: {account:Account;search:ReportSearch}) {
  const today = isoDate();
  const defaultStart = monthStart(today,-11);
  const from = typeof search.start==="string" ? parseFormDate(search.start.slice(0,32)) : undefined;
  const through = typeof search.end==="string" ? parseFormDate(search.end.slice(0,32)) : undefined;
  const filters = reportFilters("monthly",{start:from || defaultStart,end:through || today});
  const period = {start:filters.start,end:filters.end};
  const chartStart = monthStart(period.end,-23);
  const monthFilters = {...filters,start:period.start>chartStart ? period.start : chartStart};
  const roles = officeQueueRoles(account);

  const [ages,exceptionRows,dues,queue,monthly,totals,services,members] = await Promise.all([
    pendingRequestAges(),paymentExceptionTotals(),outstandingDuesByYear(),officeQueue(account,"queue",1,3,true),
    monthlyCollections(monthFilters),collectionPeriodTotals(period.start,period.end),serviceVolumes(filters),memberCollections(filters),
  ]);
  const ageRows = workflowStages.map(stage=>{
    const row = ages.find(item=>item.stage===stage);
    const values = row ? [row.recent,row.week,row.fortnight,row.older] : [0,0,0,0];
    return {stage,values,total:values.reduce((sum,value)=>sum+value,0)};
  });
  const pending = ageRows.filter(row=>row.stage!=="corrections" && row.stage!=="payment").reduce((sum,row)=>sum+row.total,0);
  const due = dues.find(row=>row.year===null);
  const dueMembers = due?.members ?? 0;
  const exceptions = exceptionRows.map(row=>({issue:row.issue,href:dashboardReport("payments",{issue:row.issue}),label:paymentIssues[row.issue],count:row.count,amount:Number(row.amount)}));
  const exceptionCount = exceptions.reduce((sum,row)=>sum+row.count,0);
  const rangeLabel = dateFormat.formatRange(dateObject(period.start),dateObject(period.end));
  const stats = [
    {label:"Requests with staff",value:count(pending),help:"Intake through issuance",href:dashboardReport("pending"),Icon:ClipboardList},
    {label:"Payment exceptions",value:count(exceptionCount),help:"Receipts and gateway payments",href:dashboardReport("payments"),Icon:TriangleAlert},
    {label:"Outstanding dues",value:taka(due?.due ?? 0),help:`${count(dueMembers)} ${dueMembers===1 ? "member" : "members"} with balances`,href:dashboardReport("dues"),Icon:Wallet},
    {label:"Net collections",value:taka(totals.total),help:rangeLabel,href:dashboardReport("monthly",period),Icon:HandCoins},
  ];
  return <div className="dashboard">
    <Heading title="Back Office dashboard">
      <Link className="btn btn-outline" href={reportPath}>All reports<ArrowUpRight size={17} aria-hidden="true"/></Link>
    </Heading>
    <section className="dashboard-section" aria-labelledby="dashboard-operations-title">
      <div className="dashboard-section-head">
        <h2 id="dashboard-operations-title">Current operations</h2>
        <div className="dashboard-snapshot-date"><CalendarDays size={16} aria-hidden="true"/>As of {dateFormat.format(dateObject(today))}</div>
      </div>
      <div className="dashboard-ledger">
        {stats.map(({label,value,help,href,Icon})=><Link href={href} prefetch={false} key={label} className="dashboard-stat">
          <span className="dashboard-stat-label"><Icon size={17} aria-hidden="true"/><span>{label}</span><ArrowUpRight className="dashboard-stat-arrow" size={15} aria-hidden="true"/></span>
          <strong>{value}</strong><small>{help}</small>
        </Link>)}
      </div>
      <RoleQueue roles={roles} rows={queue}/>
      <div className="dashboard-pair">
        <ChartPanel title="Pending requests by age" caption="Days at the current stage" href={dashboardReport("pending")}>
          <AgeChart rows={ageRows} roles={roles}/>
        </ChartPanel>
        <ChartPanel title="Payment reconciliation" caption="Open exceptions by type" href={dashboardReport("payments")}>
          <ExceptionChart items={exceptions}/>
        </ChartPanel>
      </div>
      <ChartPanel title="Outstanding dues by year" caption="Membership terms ending in June" href={dashboardReport("dues")}>
        <DuesChart rows={dues}/>
      </ChartPanel>
    </section>

    <section className="dashboard-section dashboard-trends" id="trends" aria-labelledby="dashboard-trends-title">
      <div className="dashboard-trends-head">
        <div><h2 id="dashboard-trends-title">Collections and service trends</h2><p>{rangeLabel}</p></div>
        <ReportFilterForm dateRange anchor="trends" key={`${period.start}:${period.end}`}>
          <FormField name="start" label="From" type="date" required defaultValue={period.start}/>
          <FormField name="end" label="Through" type="date" required defaultValue={period.end}/>
          <button className="btn">Apply dates</button>
          {(from || through) && <Link href={dashboardPath+"#trends"} className="dashboard-report-link">Reset</Link>}
        </ReportFilterForm>
      </div>
      <ChartPanel title="Monthly collections" caption={monthFilters.start!==period.start ? "Latest 24 months in the selected period · BDT" : "Net collections by month · BDT"}
        href={dashboardReport("monthly",period)} className="dashboard-monthly-panel">
        <MonthlyChart rows={monthly} start={period.start} end={period.end}/>
      </ChartPanel>
      <div className="dashboard-pair">
        <ChartPanel title="Service volumes" caption="Received, issued, and declined" href={dashboardReport("services",period)}>
          <VolumeChart rows={services} period={period}/>
        </ChartPanel>
        <ChartPanel title="Service turnaround" caption="Median elapsed time for issued requests" href={dashboardReport("services",period)}>
          <DurationChart rows={services} period={period}/>
        </ChartPanel>
      </div>
      <ChartPanel title="Collections by member" caption="Top 10 by net collections" href={dashboardReport("members",period)}>
        <MemberChart rows={members.slice(0,10)} period={period}/>
      </ChartPanel>
    </section>
  </div>;
}
