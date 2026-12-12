import { cashPaymentState, certificatePaymentState, gatewayCertificateKinds } from "./catalog";
import { collectionsLedger } from "./collections";
import { query } from "./db";
import { reportPageSize, type ReportFilters } from "./report-filters";

export function reportWindow(filters: ReportFilters): [limit:number|null,offset:number] {
  return filters.print ? [null,0] : [reportPageSize+1,(filters.page-1)*reportPageSize];
}

const pendingStates = ["operator","reviewer","approver","issuing","corrections","payment",cashPaymentState,certificatePaymentState];

// Old audit entries used an action and role without an explicit destination.
const auditDestination = `coalesce(a.detail->>'toState',case
  when a.action='Forwarded' and a.role in ('operator','admin','vendor') then 'reviewer'
  when a.action='Forwarded' and a.role='reviewer' then 'approver'
  when a.action='Returned for signing review' then 'reviewer'
  when a.action in ('Payment verified','Test payment confirmed') and r.kind=any($1::text[]) then 'operator'
  when a.action='Submitted' and r.kind not in ('membership','renewal','dues-settlement','cash-incentive')
    and r.kind<>all($1::text[]) then 'operator'
  when a.action in ('Payment verified','Test payment confirmed') and r.kind in ('membership','cash-incentive') then 'operator'
  when a.action in ('Payment verified','Test payment confirmed') then 'issuing'
  when a.action='Approved, payment requested' then 'payment'
  when a.action='Approved' and r.kind in ('profile','enquiry') then 'completed'
  when a.action='Approved' then 'issuing'
  when a.action='Corrections requested' then 'corrections'
  when a.action='Declined' then 'declined'
  when a.action='Certificate released' then 'issued'
end)`;

export type RequestReportRow = {
  id:string; kind:string; state:string; company:string|null; member:string|null; stage:string;
  since:string; days:number; amount:number;
};

const reportStage = `case when r.state in ('${cashPaymentState}','${certificatePaymentState}') then 'payment' else r.state end`;
const requestReportFields = `r.id,r.kind,r.state,r.amount,coalesce(c.name,r.data->>'company',r.data->>'exporter') as company,
  m.serial as member,${reportStage} as stage`;
const requestCompany = `left join companies c on c.id=r.company_id left join memberships m on m.company_id=r.company_id`;
const stageEntry = `left join lateral (
  select a.created_at from audit a where a.request_id=r.id
    and ${auditDestination}=r.state and (a.detail->>'fromState') is distinct from r.state
  order by a.id desc limit 1
) entered on true
cross join lateral (
  select (coalesce(entered.created_at,case when r.state='operator' then r.submitted_at end,r.updated_at) at time zone 'Asia/Dhaka')::date as since
) stage_date`;
const daysSince = `greatest(0,(now() at time zone 'Asia/Dhaka')::date-stage_date.since)`;

export function pendingRequests(f:ReportFilters) {
  return query<RequestReportRow>(`select ${requestReportFields},stage_date.since::text,${daysSince} as days
    from requests r ${requestCompany} ${stageEntry}
    where r.state=any($2::text[]) and ($3='' or r.kind=$3)
      and ($4='' or ${reportStage}=$4)
      and (nullif($5,'')::date is null or stage_date.since>=nullif($5,'')::date)
      and (nullif($6,'')::date is null or stage_date.since<=nullif($6,'')::date)
    order by array_position($2::text[],${reportStage}),
      stage_date.since,r.id limit $7 offset $8`,
    [gatewayCertificateKinds,pendingStates,f.service,f.stage,f.start,f.end,...reportWindow(f)]);
}

export function pendingRequestAges() {
  return query<{stage:string; recent:number; week:number; fortnight:number; older:number}>(`with pending as (
    select ${reportStage} as stage,${daysSince} as age
    from requests r ${stageEntry} where r.state=any($2::text[])
  ) select stage,count(*) filter(where age<=2)::int as recent,
    count(*) filter(where age between 3 and 7)::int as week,
    count(*) filter(where age between 8 and 14)::int as fortnight,
    count(*) filter(where age>=15)::int as older from pending group by stage`,
  [gatewayCertificateKinds,pendingStates]);
}

export async function reportRequest(id: string) {
  const [record] = await query<RequestReportRow>(`select ${requestReportFields},stage_date.since::text,${daysSince} as days
    from requests r ${requestCompany} ${stageEntry}
    where r.id=$2 and r.state<>'draft'`,[gatewayCertificateKinds,id]);
  return record;
}

export type CorrectionRow = {
  id:string; kind:string; company:string|null; member:string|null; reason:string|null;
  returned:string; response:string|null; days:number|null; times:number; awaiting:boolean;
};

export function correctionsReport(f:ReportFilters) {
  return query<CorrectionRow>(`select r.id,r.kind,coalesce(c.name,r.data->>'company',r.data->>'exporter') as company,
      m.serial as member,returned.reason,returned.day::text,response.day::text as response,returned.times,
      r.state='corrections' as awaiting,
      case when response.day is not null or r.state='corrections'
        then greatest(0,coalesce(response.day,(now() at time zone 'Asia/Dhaka')::date)-returned.day) end as days
    from requests r ${requestCompany}
    join lateral (
      select a.id,a.detail->>'note' as reason,(a.created_at at time zone 'Asia/Dhaka')::date as day,count(*) over ()::int as times
      from audit a where a.request_id=r.id and a.action='Corrections requested'
      order by a.id desc limit 1
    ) returned on true
    left join lateral (
      select (a.created_at at time zone 'Asia/Dhaka')::date as day
      from audit a where a.request_id=r.id and a.id>returned.id and a.action='Submitted' order by a.id limit 1
    ) response on true
    where r.state<>'draft' and ($1 or r.state='corrections') and ($2='' or r.kind=$2)
      and (not $3 or returned.times>1)
      and (nullif($4,'')::date is null or returned.day>=nullif($4,'')::date)
      and (nullif($5,'')::date is null or returned.day<=nullif($5,'')::date)
    order by (r.state='corrections') desc,returned.day,r.id limit $6 offset $7`,
    [f.corrections==="all",f.service,f.repeated,f.start,f.end,...reportWindow(f)]);
}

type PaymentException = {
  id:string; issue:string; channel:string; reference:string; amount:string; day:string; company:string|null;
  member:string|null; requests:string[]; test:boolean; dues_receipt:boolean;
};

const exceptions = `with exceptions as (
    select p.id,case when p.stage in ('duplicate','recorded','reviewed','risk review','refund due') then p.stage else 'uncredited' end as issue,
      p.channel,coalesce(nullif(p.reference,''),p.gateway_id,'BC-'||upper(left(p.id::text,8))) as reference,
      coalesce(p.gateway_test_amount,p.amount) as amount,
      coalesce(p.receipt_date,(coalesce(p.settled_at,p.created_at) at time zone 'Asia/Dhaka')::date) as day,
      coalesce(c.name,r.data->>'company',r.data->>'exporter') as company,m.serial as member,
      case when p.request_id is not null then array[p.request_id] else coalesce(lines.requests,'{}') end as requests,
      p.gateway_test_amount is not null as test,false as dues_receipt
    from payments p left join requests r on r.id=p.request_id
    left join companies c on c.id=coalesce(r.company_id,p.checkout_company_id)
    left join memberships m on m.company_id=c.id
    left join lateral (
      select array_agg(a.request_id order by a.request_id) as requests,sum(a.amount) as allocated
      from payment_allocations a where a.payment_id=p.id
    ) lines on p.request_id is null
    where p.channel in ('online','cash') and (
      p.stage in ('duplicate','recorded','reviewed','risk review','refund due')
      or p.stage='credited' and p.request_id is null and coalesce(lines.allocated,0)<>p.amount
      or p.stage not in ('credited','refunded') and (p.settled_at is not null or p.channel='online' and p.reference is not null)
    )
    union all
    select d.id,case when d.state='review' then 'recorded' else 'reviewed' end,'cash',d.details->>'reference',
      (select sum((line->>'amount')::bigint) from jsonb_array_elements(d.snapshot->'lines') line),
      (d.details->>'date')::date,c.name,m.serial,'{}'::uuid[],false,true
    from membership_dues_changes d join companies c on c.id=d.company_id join memberships m on m.company_id=c.id
    where d.kind='receipt' and d.state in ('review','approval')
  )`;

export function paymentExceptions(f:ReportFilters) {
  return query<PaymentException>(`${exceptions}
    select id,issue,channel,reference,amount,day::text,company,member,requests,test,dues_receipt from exceptions
    where ($1='' or issue=$1) and ($2='' or channel=$2)
      and ($3='' or strpos(lower(reference),lower($3))>0)
      and (nullif($4,'')::date is null or day>=nullif($4,'')::date)
      and (nullif($5,'')::date is null or day<=nullif($5,'')::date)
    order by day,id limit $6 offset $7`,
    [f.issue,f.channel,f.q,f.start,f.end,...reportWindow(f)]);
}

export function paymentExceptionTotals() {
  return query<{issue:string; count:number; amount:string}>(`${exceptions}
    select issue,count(*)::int as count,coalesce(sum(amount),0) as amount from exceptions group by issue`);
}

type ServiceVolume = {
  kind:string; received:number; issued:number; declined:number;
  turnaround:number|null; operator:number|null; reviewer:number|null; approver:number|null;
};

export function serviceVolumes(f:ReportFilters) {
  return query<ServiceVolume>(`with bounds as (
    select $2::date::timestamp at time zone 'Asia/Dhaka' as starts,
      ($3::date+1)::timestamp at time zone 'Asia/Dhaka' as ends
  ), service_requests as (
    select r.id,r.kind,coalesce(submitted.created_at,r.submitted_at,r.created_at) as received_at,
      c.issued_on,case when r.state='declined' and declined.action is distinct from 'Unpaid renewal canceled'
        then coalesce(declined.created_at,r.updated_at) end as declined_at,
      coalesce(released.created_at,case when (r.updated_at at time zone 'Asia/Dhaka')::date=c.issued_on then r.updated_at end) as released_at
    from requests r left join certificates c on c.request_id=r.id
    left join lateral (
      select a.created_at from audit a where a.request_id=r.id and a.action='Submitted' order by a.id limit 1
    ) submitted on true
    left join lateral (
      select a.created_at,a.action from audit a where a.request_id=r.id and
        (a.action in ('Declined','Unpaid renewal canceled') or a.detail->>'toState'='declined')
      order by a.id desc limit 1
    ) declined on r.state='declined'
    left join lateral (
      select a.created_at from audit a where a.request_id=r.id and a.action='Certificate released' order by a.id desc limit 1
    ) released on c.id is not null
    where r.state<>'draft' and ($4='' or r.kind=$4)
  ), measured as (
    select s.*,(s.received_at>=b.starts and s.received_at<b.ends) as received_in_period,
      (s.issued_on between $2::date and $3::date) as issued_in_period,
      (s.declined_at>=b.starts and s.declined_at<b.ends) as declined_in_period
    from service_requests s cross join bounds b
  ), transitions as (
    select r.id,a.id as event_id,a.created_at,${auditDestination} as destination,a.detail->>'fromState' as source
    from measured r join audit a on a.request_id=r.id where r.issued_in_period
  ), visits as (
    select id,destination,created_at,
      lead(created_at) over (partition by id order by event_id) as left_at
    from transitions where destination is not null and destination is distinct from source
  ), stage_time as (
    select id,
      sum(extract(epoch from left_at-created_at)/86400) filter(where destination='operator') as operator,
      sum(extract(epoch from left_at-created_at)/86400) filter(where destination='reviewer') as reviewer,
      sum(extract(epoch from left_at-created_at)/86400) filter(where destination='approver') as approver
    from visits where left_at>=created_at group by id
  ) select r.kind,count(*) filter(where received_in_period)::int as received,
    count(*) filter(where issued_in_period)::int as issued,count(*) filter(where declined_in_period)::int as declined,
    percentile_cont(0.5) within group (order by
      case when released_at>=received_at then extract(epoch from released_at-received_at)/86400
        when issued_on>=(received_at at time zone 'Asia/Dhaka')::date then issued_on-(received_at at time zone 'Asia/Dhaka')::date
      end) filter(where issued_in_period) as turnaround,
    percentile_cont(0.5) within group (order by stage.operator) as operator,
    percentile_cont(0.5) within group (order by stage.reviewer) as reviewer,
    percentile_cont(0.5) within group (order by stage.approver) as approver
    from measured r left join stage_time stage on stage.id=r.id
    where received_in_period or issued_in_period or declined_in_period group by r.kind order by r.kind`,
    [gatewayCertificateKinds,f.start,f.end,f.service]);
}

type IssuedDocument = {
  id:string; kind:string; serial:string; member:string; company:string; issued:string; officer:string|null; historical:boolean;
};

export function issuedDocuments(f:ReportFilters) {
  return query<IssuedDocument>(`select c.id,c.kind,doc.serial,m.serial as member,c.company_name as company,
      c.issued_on::text as issued,coalesce(approved.name,issued.name) as officer,c.historical
    from certificates c join memberships m on m.company_id=c.company_id left join requests r on r.id=c.request_id
    cross join lateral (
      select coalesce(case when c.kind in ('membership','renewal') then c.serial
        when c.kind='origin' then nullif(r.data->>'epb','')
        else nullif(r.summary->>'reference','') end,
        'BC-'||upper(left(coalesce(c.request_id,c.id)::text,8))) as serial
    ) doc
    left join lateral (
      select officer.name from audit a join accounts officer on officer.id=a.actor
      where a.request_id=c.request_id and a.role='approver' and a.action in ('Approved','Approved, payment requested')
      order by a.id desc limit 1
    ) approved on true
    left join lateral (
      select officer.name from audit a join accounts officer on officer.id=a.actor
      where a.request_id=c.request_id and a.detail->>'toState'='issuing'
      order by a.id desc limit 1
    ) issued on true
    where c.issued_on between $1::date and $2::date and ($3='' or c.kind=$3)
      and strpos(m.serial,$4)>0 and ($5='' or strpos(lower(doc.serial),lower($5))>0)
    order by c.issued_on desc,c.id limit $6 offset $7`,
    [f.start,f.end,f.service,f.member,f.q,...reportWindow(f)]);
}

type CollectionTotal = { services:string; fees:string; total:string };
const collectionEntries = `
  with ledger as (${collectionsLedger}), entries as (
    select kind,company_id,credited as day,amount from ledger where credited between $1::date and $2::date
    union all select kind,company_id,refunded,-amount from ledger where refunded between $1::date and $2::date
  )`;
const membershipPayment = "kind in ('membership','renewal')";
const collectionTotals = `coalesce(sum(amount) filter (where not ${membershipPayment}),0) as services,
  coalesce(sum(amount) filter (where ${membershipPayment}),0) as fees,coalesce(sum(amount),0) as total`;

export async function collectionPeriodTotals(start:string,end:string) {
  const [totals] = await query<CollectionTotal>(`${collectionEntries} select ${collectionTotals} from entries`,[start,end]);
  return totals;
}

export function monthlyCollections(f:ReportFilters) {
  return query<CollectionTotal & {month:string}>(`${collectionEntries},
    totals as (select date_trunc('month',day::timestamp) as month,${collectionTotals} from entries group by 1)
    select to_char(months.month,'YYYY-MM-DD') as month,coalesce(services,0) as services,
      coalesce(fees,0) as fees,coalesce(total,0) as total
    from generate_series(date_trunc('month',$1::date::timestamp),date_trunc('month',$2::date::timestamp),'1 month') months(month)
    left join totals on totals.month=months.month
    order by months.month desc limit $3 offset $4`,[f.start,f.end,...reportWindow(f)]);
}

export function memberCollections(f:ReportFilters) {
  const sortColumns:Record<string,string> = {total:"total",services:"services",fees:"fees"};
  const [key,direction] = f.sort.split("-");
  const sort = `${sortColumns[key] ?? "total"} ${direction==="asc" ? "asc" : "desc"}`;
  return query<CollectionTotal & {member:string;company:string}>(`${collectionEntries}
    select m.serial as member,c.name as company,${collectionTotals}
    from entries e join memberships m on m.company_id=e.company_id join companies c on c.id=m.company_id
    where strpos(m.serial,$3)>0 and ($4='' or strpos(lower(c.name),lower($4))>0)
    group by m.serial,c.name order by ${sort},m.serial limit $5 offset $6`,
    [f.start,f.end,f.member,f.q,...reportWindow(f)]);
}
