import { membershipDuesReport } from "./membership-dues";
import { cashPaymentState, certificatePaymentState, fiscalYear, gatewayCertificateKinds } from "./catalog";
import { type Account, type PortalRequest, check, hasRole, idString, manualTesting, mayRead, query, restricted } from "./db";

export const recent = (account: Account) => query<PortalRequest>(`select id,kind,state,created_at,updated_at,amount,year from requests
  where account_id=$1 or company_id=$2 order by updated_at desc limit 100`,[account.id,account.company_id]);
export const openMembershipApplication = async (accountId: string, client?: import("pg").PoolClient) => {
  const sql = `select id,state from requests where account_id=$1 and kind='membership' and state<>'declined'
    order by (state='draft'),created_at desc limit 1`;
  type Application = Pick<PortalRequest,"id" | "state">;
  const rows = client ? (await client.query<Application>(sql,[accountId])).rows : await query<Application>(sql,[accountId]);
  return rows[0];
};
export const certificates = (account: Account) => query(`select id,kind,issued_on::text,expires_on::text,serial,historical
  from certificates where company_id=$1 order by issued_on desc,id`,[account.company_id]);
export const notifications = (account: Account) => query(`select id,message,request_id,created_at,read_at from notifications
  where account_id=$1 order by id desc limit 100`,[account.id]);
export const cashIncentiveCart = (account: Account) => query<{
  id:string; state:string; amount:number; payment_id:string | null; payment_stage:string | null;
}>(`select r.id,r.state,r.amount,
  p.id as payment_id,p.stage as payment_stage
  from requests r left join lateral (
    select id,stage from request_payments where request_id=r.id
      and (active_online or stage in ('recorded','reviewed')) order by created_at desc limit 1
  ) p on true
  where r.kind='cash-incentive' and r.company_id=$1 and r.state not in ('draft','declined','issued')
  order by r.updated_at desc`,[account.company_id]);
export async function cashIncentivePayment(account: Account, value: string) {
  const id = idString(value);
  const [payment] = await query<{
    id:string; stage:string; channel:string; amount:number; gateway_test_amount:number | null; reference:string | null; url:string | null; active:boolean | null;
  }>(`select p.id,p.stage,p.channel,p.amount,p.gateway_test_amount,p.reference,p.actors->>'url' as url,
    (select bool_or(active_online) from request_payments where id=p.id) as active
    from payments p where p.id=$1 and (p.channel='online' or ($3 and p.channel='test')) and (p.checkout_company_id=$2 or exists (
      select 1 from requests r where r.id=p.request_id and r.company_id=$2 and r.kind='cash-incentive'))`,[id,account.company_id,manualTesting()]);
  check(payment,"Payment not found.",404);
  const applications = await query<{id:string; state:string; amount:number; certificate:string | null}>(`select r.id,r.state,p.amount,c.id as certificate
    from request_payments p join requests r on r.id=p.request_id left join certificates c on c.request_id=r.id
      and p.stage='credited' where p.id=$1 and r.company_id=$2 order by r.created_at`,[id,account.company_id]);
  return { payment,applications };
}
export async function officeQueue(account: Account, mode: string, page: number) {
  const roles = account.roles.filter(role => ["operator","reviewer","approver"].includes(role));
  if (hasRole(account,"admin","vendor") && !roles.includes("operator")) roles.push("operator");
  return query(`select r.id,r.state,r.kind,r.created_at,r.updated_at,r.amount,r.year,
      case when r.state in ('cash-payment',$6) or ($1 and r.kind='cash-incentive') then null else coalesce(c.name,r.data->>'company') end as company,
      coalesce((select p.stage from request_payments p where p.request_id=r.id and p.stage in ('recorded','reviewed','risk review','refund due','duplicate') order by p.created_at desc limit 1),'') as payment_state
    from requests r left join companies c on c.id=r.company_id
    where r.state<>'draft' and (
      ($3='all' and r.state not in ('cash-payment',$6) and (not $1 or r.kind<>'cash-incentive' or r.state in ('approver','payment','issuing','issued','declined')))
      or (r.state=any($2) and (not $1 or r.kind<>'cash-incentive' or r.state='approver'))
      or (r.state='issuing' and 'operator'=any($2) and (not $1 or r.kind<>'cash-incentive'))
      or exists (select 1 from request_payments p where p.request_id=r.id and (
        (p.stage='recorded' and r.state<>$6 and (not $1 or r.kind<>'cash-incentive')
          and ('reviewer'=any($2) or ('operator'=any($2) and $3='all')))
        or ('approver'=any($2) and (p.stage='risk review' or (r.state<>$6 and p.stage in ('reviewed','refund due','duplicate'))))))
      or (r.state='payment' and r.kind<>all($5::text[]) and 'operator'=any($2) and (not $1 or r.kind<>'cash-incentive') and not exists
        (select 1 from request_payments p where p.request_id=r.id and (p.stage in ('recorded','reviewed','risk review')
          or (r.kind in ('cash-incentive','membership') and p.active_online))))
    ) order by r.updated_at desc limit 30 offset $4`,[restricted(account,"cash-incentive"),roles,mode,(page-1)*30,gatewayCertificateKinds,certificatePaymentState]);
}
export type RequestAuditEntry = {
  id: string; action: string; role: string; actor: string | null; created_at: Date;
  detail: {
    category?: string; asset?: string; name?: string; note?: string; fields?: string[];
    fromState?: string; toState?: string; payment?: string; amount?: number; reference?: string; date?: string; enquirySent?: boolean;
  };
};

export async function requestAccess(account: Account, value: string) {
  const id = idString(value);
  const [row] = await query<PortalRequest>(`select r.*, exists(select 1 from accounts a where a.id=r.account_id and a.kind='guest') as guest_application
    from requests r where r.id=$1`,[id]);
  check(row,"Request not found.",404);
  const certificatePayment = row.state === certificatePaymentState;
  const paymentOnly = (row.state === cashPaymentState || certificatePayment) && hasRole(account,"approver");
  check(paymentOnly || mayRead(account,row),"Request not found.",404);
  const limited = paymentOnly || restricted(account,row.kind);
  if (limited) {
    check(hasRole(account,"approver") && ["approver","payment",cashPaymentState,certificatePaymentState,"issuing","issued","declined"].includes(row.state),"Request not found.",404);
    const payments = await query(`select rp.id,rp.stage,rp.channel,rp.amount,p.gateway_test_amount
      from request_payments rp join payments p on p.id=rp.id
      where rp.request_id=$1 and rp.stage=any($2::text[])`,[row.id,certificatePayment ? ["risk review"] : ["reviewed","risk review","duplicate"]]);
    if (paymentOnly) check(payments.length,"Request not found.",404);
    return { row,limited,payments };
  }
  return { row,limited,payments:[] };
}

export async function requestDetails(account: Account, value: string) {
  const {row,limited,payments:limitedPayments} = await requestAccess(account,value);
  if (limited) {
    const safe: PortalRequest = { id:row.id,account_id:"",company_id:null,kind:row.kind,state:row.state,amount:row.amount,year:row.year,created_at:row.created_at,updated_at:row.updated_at,
      data:{}, summary:{ fob:row.summary.fob,ceiling:row.summary.ceiling,review:row.summary.review }, signature:null };
    return { row:safe,assets:[],timeline:[],payments:limitedPayments,certificate:null,limited };
  }
  const id = row.id;
  const [assets,timeline,payments,cert] = await Promise.all([
    query<{id:string;category:string;name:string;mime:string}>("select id,category,name,mime from assets where request_id=$1 order by created_at,id",[id]),
    query<RequestAuditEntry>(`select a.id,a.action,a.role,a.created_at,
      case when $2 then a.detail else jsonb_strip_nulls(jsonb_build_object(
        'note',case when a.action in ('Corrections requested','Declined') then a.detail->>'note' end,
        'category',case when a.action='Document uploaded' then a.detail->>'category' end,
        'asset',case when a.action='Document uploaded' then a.detail->>'asset' end,
        'name',case when a.action='Document uploaded' then a.detail->>'name' end,
        'payment',case when a.action in ('Payment verified','Test payment confirmed') then a.detail->>'payment' end,
        'amount',case when a.action in ('Submitted','Approved, payment requested','Cash receipt recorded','Full refund recorded') then a.detail->'amount' end,
        'enquirySent',case when a.action='Submitted' then a.detail->'enquirySent' end,
        'fromState',a.detail->>'fromState','toState',a.detail->>'toState')) end as detail,
      case when $2 then ac.name else null end as actor from audit a left join accounts ac on ac.id=a.actor
      where request_id=$1 and ($2 or a.action not in ('AI letter draft created','AI NOC draft created','Request details edited')) order by a.id desc`,[id,account.kind === "staff"]),
    query(`select rp.id,rp.stage,rp.channel,rp.amount,p.gateway_test_amount,p.checkout_company_id is not null as cart,rp.reference,rp.receipt_date::text,rp.settled_at,rp.active_online
      from request_payments rp join payments p on p.id=rp.id
      where rp.request_id=$1 and (rp.stage not in ('created','failed') or ($2 and rp.active_online))
      order by rp.created_at desc`,[id,[...gatewayCertificateKinds,"cash-incentive","membership"].includes(row.kind)]),
    query("select id,kind,issued_on::text from certificates where request_id=$1",[id]),
  ]);
  return { row,assets,timeline,payments,certificate:cert[0],limited:false };
}
export async function report(start: string, end: string, year = fiscalYear()) {
  return Promise.all([
    membershipDuesReport(year),
    query(`select kind,count(*)::int as received,
      count(*) filter(where state in ('issued','completed'))::int as served,
      count(*) filter(where state in ('operator','reviewer','approver','payment','cash-payment','issuing','corrections'))::int as open,
      count(*) filter(where state in ('payment','cash-payment'))::int as awaiting from requests where state<>'draft'
      and created_at >= $1::date::timestamp at time zone 'Asia/Dhaka'
      and created_at < ($2::date+1)::timestamp at time zone 'Asia/Dhaka' group by kind order by kind`,[start,end]),
    query(`with ledger as (
      select case when r.kind='dues-settlement' then 'renewal' else r.kind end as kind,p.channel,p.amount,coalesce(p.receipt_date,(p.settled_at at time zone 'Asia/Dhaka')::date) as credited,
      (p.refunded_at at time zone 'Asia/Dhaka')::date as refunded from request_payments p join requests r on r.id=p.request_id
      join payments checkout on checkout.id=p.id
      where p.stage in ('credited','refund due','refunded') and checkout.gateway_test_amount is null
      union all select 'renewal','historical',amount,receipt_date,null from historical_receipts
      union all select 'renewal','cash',-l.amount,(c.details->>'date')::date,null
        from membership_dues_ledger l join membership_dues_changes c on c.id=l.change_id where l.kind='receipt'
    ) select kind,channel,coalesce(sum(amount) filter(where credited between $1 and $2),0)::int as gross,
      coalesce(sum(amount) filter(where refunded between $1 and $2),0)::int as refunds from ledger
      where credited between $1 and $2 or refunded between $1 and $2 group by kind,channel order by kind,channel`,[start,end]),
  ]);
}
