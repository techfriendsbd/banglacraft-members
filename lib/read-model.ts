import { fiscalYear } from "./catalog";
import { type Account, type PortalRequest, check, hasRole, idString, mayRead, query, restricted } from "./db";

export const recent = (account: Account) => query<PortalRequest>(`select id,kind,state,created_at,updated_at,amount,year from requests
  where account_id=$1 or company_id=$2 order by updated_at desc limit 100`,[account.id,account.company_id]);
export const certificates = (account: Account) => query(`select id,kind,issued_on::text,expires_on::text,serial,historical
  from certificates where company_id=$1 order by issued_on desc,id`,[account.company_id]);
export const notifications = (account: Account) => query(`select id,message,request_id,created_at,read_at from notifications
  where account_id=$1 order by id desc limit 100`,[account.id]);
export async function officeQueue(account: Account, mode: string, page: number) {
  const roles = account.roles.filter(role => ["operator","reviewer","approver"].includes(role));
  if (hasRole(account,"admin","vendor") && !roles.includes("operator")) roles.push("operator");
  return query(`select r.id,r.state,r.kind,r.created_at,r.updated_at,r.amount,r.year,
      case when $1='president' and r.kind='cash-incentive' then null else coalesce(c.name,r.data->>'company') end as company,
      coalesce((select p.stage from payments p where p.request_id=r.id and p.stage in ('recorded','reviewed','risk review','refund due','duplicate') order by p.created_at desc limit 1),'') as payment_state
    from requests r left join companies c on c.id=r.company_id
    where r.state<>'draft' and (
      ($3='all' and (coalesce($1,'')<>'president' or r.kind<>'cash-incentive' or r.state in ('approver','payment','issuing','issued','declined')))
      or (r.state=any($2) and (coalesce($1,'')<>'president' or r.kind<>'cash-incentive' or r.state='approver'))
      or (r.state='issuing' and 'operator'=any($2) and (coalesce($1,'')<>'president' or r.kind<>'cash-incentive'))
      or exists (select 1 from payments p where p.request_id=r.id and (
        ('operator'=any($2) and p.stage='recorded' and $3='all') or ('reviewer'=any($2) and p.stage='recorded' and (coalesce($1,'')<>'president' or r.kind<>'cash-incentive'))
        or ('approver'=any($2) and p.stage in ('reviewed','risk review','refund due','duplicate'))))
      or (r.state='payment' and 'operator'=any($2) and (coalesce($1,'')<>'president' or r.kind<>'cash-incentive') and not exists
        (select 1 from payments p where p.request_id=r.id and p.stage in ('recorded','reviewed','risk review')))
    ) order by r.updated_at desc limit 30 offset $4`,[account.office,roles,mode,(page-1)*30]);
}
export async function requestDetails(account: Account, value: string) {
  const id = idString(value);
  const [row] = await query<PortalRequest>("select * from requests where id=$1",[id]);
  check(row && mayRead(account,row),"Request not found.",404);
  if (restricted(account,row.kind)) {
    check(hasRole(account,"approver") && ["approver","payment","issuing","issued","declined"].includes(row.state),"Request not found.",404);
    const safe: PortalRequest = { id:row.id,account_id:"",company_id:null,kind:row.kind,state:row.state,amount:row.amount,year:row.year,created_at:row.created_at,updated_at:row.updated_at,
      data:{}, summary:{ fob:row.summary.fob,ceiling:row.summary.ceiling,review:row.summary.review }, signature:null };
    const payments = await query("select id,stage,channel,amount from payments where request_id=$1 and stage in ('reviewed','risk review','duplicate')",[row.id]);
    return { row:safe,assets:[],timeline:[],payments,certificate:null,limited:true };
  }
  const [assets,timeline,payments,cert] = await Promise.all([
    query("select id,category,name from assets where request_id=$1 order by created_at",[id]),
    query(`select a.action,a.role,a.created_at,
      case when $2 then a.detail else jsonb_build_object('note',case when a.action in ('Corrections requested','Declined') then a.detail->>'note' end) end as detail,
      case when $2 then ac.name else null end as actor from audit a left join accounts ac on ac.id=a.actor
      where request_id=$1 and ($2 or a.action not in ('AI letter draft created','Request details edited')) order by a.id desc`,[id,account.kind === "staff"]),
    query("select id,stage,channel,amount,reference,receipt_date::text,settled_at from payments where request_id=$1 and stage not in ('created','failed') order by created_at desc",[id]),
    query("select id,kind,issued_on::text from certificates where request_id=$1",[id]),
  ]);
  return { row,assets,timeline,payments,certificate:cert[0],limited:false };
}
export async function report(start: string, end: string, year = fiscalYear()) {
  return Promise.all([
    query(`select status,count(*)::int as total,count(*) filter(where paid_through>=$1)::int as paid,
      count(*) filter(where status='active' and (paid_through is null or paid_through<$1))::int as due from memberships group by status`,[year]),
    query(`select kind,count(*)::int as received,
      count(*) filter(where state in ('issued','completed'))::int as served,
      count(*) filter(where state in ('operator','reviewer','approver','payment','issuing','corrections'))::int as open,
      count(*) filter(where state='payment')::int as awaiting from requests where state<>'draft'
      and created_at >= $1::date::timestamp at time zone 'Asia/Dhaka'
      and created_at < ($2::date+1)::timestamp at time zone 'Asia/Dhaka' group by kind order by kind`,[start,end]),
    query(`with ledger as (
      select r.kind,p.channel,p.amount,coalesce(p.receipt_date,(p.settled_at at time zone 'Asia/Dhaka')::date) as credited,
      (p.refunded_at at time zone 'Asia/Dhaka')::date as refunded from payments p join requests r on r.id=p.request_id
      where p.stage in ('credited','refund due','refunded')
      union all select 'renewal','historical',amount,receipt_date,null from historical_receipts
    ) select kind,channel,coalesce(sum(amount) filter(where credited between $1 and $2),0)::int as gross,
      coalesce(sum(amount) filter(where refunded between $1 and $2),0)::int as refunds from ledger
      where credited between $1 and $2 or refunded between $1 and $2 group by kind,channel order by kind,channel`,[start,end]),
  ]);
}
