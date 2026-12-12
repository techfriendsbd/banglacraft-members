import type { PoolClient } from "pg";
import { annualMembershipDues, fiscalYear } from "./catalog";
import { check, idString, isoDate, query, transaction, type Account, type PortalRequest } from "./db";

export const firstAutomaticDuesYear = 2028;
export const duesRequired = (kind: string) => ["cash-incentive", "letter", "origin", "noc"].includes(kind);
export const duesRequiredMessage = "Member services require an active membership with zero outstanding dues.";
export function fullDuesGateway() {
  const live = process.env.SSL_MODE==="live" ||
    (process.env.SSL_MODE==="live-test" && process.env.MEMBERSHIP_DUES_LIVE==="1");
  return (live && !!process.env.SSL_LIVE_STORE && !!process.env.SSL_LIVE_PASSWORD && process.env.PORTAL_TEST!=="1") ||
    (process.env.PORTAL_TEST==="1" && process.env.SSL_MODE==="sandbox" && !!process.env.SSL_TEST_STORE && !!process.env.SSL_TEST_PASSWORD);
}
export type DuesLine = { year: number; amount: number };
type DuesMember = { company_id: string; status: string; paid_through: number | null; enrolled_on: string | null };

export function duesTerm(year: number) {
  return `July ${year - 1} – June ${year}`;
}

// Reconstruct eligibility from approved status changes, including years when a job did not run.
const annualYears = `
  select m.company_id,term.year, $4::int as amount
  from memberships m
  cross join generate_series($2::int,$3::int) as term(year)
  cross join lateral (select make_date(term.year-1,7,1) as starts, make_date(term.year,7,1) as ends) dates
  where ($1::uuid is null or m.company_id=$1) and term.year>coalesce(m.paid_through,0)
    and (m.enrolled_on is null or m.enrolled_on<dates.ends)
    and (
      coalesce(
        (select s.status from membership_dues_status s where s.company_id=m.company_id and s.changed_on<=dates.starts
          order by s.changed_on desc,s.id desc limit 1),
        (select s.previous_status from membership_dues_status s where s.company_id=m.company_id
          order by s.changed_on,s.id limit 1),
        m.status
      )='active'
      or exists (select 1 from membership_dues_status s where s.company_id=m.company_id and s.status='active'
        and s.changed_on>=dates.starts and s.changed_on<dates.ends)
    )
    and not exists (select 1 from membership_dues_ledger l where l.company_id=m.company_id
      and l.year=term.year and l.kind in ('annual','settlement'))`;

export async function membershipBalance(companyId: string | null, client?: PoolClient, date = new Date()) {
  if (!companyId) return null;
  const year = fiscalYear(date);
  const sql = "select company_id,status,paid_through,enrolled_on::text from memberships where company_id=$1";
  const [member] = client ? (await client.query<DuesMember>(sql+" for update",[companyId])).rows : await query<DuesMember>(sql,[companyId]);
  if (!member) return null;
  const statement = `
    with entries as (
      select year,amount from membership_dues_ledger where company_id=$1 and year<=$3+1
      union all select year,amount from (${annualYears}) annual
    )
    select coalesce((select max(id)::text from membership_dues_status where company_id=$1),'0') as status_version,
      coalesce((select jsonb_agg(data order by data.year)
        from (select year,sum(amount) as amount from entries group by year having sum(amount)<>0) data),'[]') as entries,
      exists(select 1 from membership_dues_changes where company_id=$1 and kind='opening' and state='approved') as reconciled,
      exists(select 1 from membership_dues_ledger where company_id=$1 and year=$3+1 and kind='annual') as billed_next`;
  type Ledger = {status_version: string; entries: DuesLine[]; reconciled: boolean; billed_next: boolean};
  const args = [companyId,firstAutomaticDuesYear,year,annualMembershipDues];
  const [ledger] = client ? (await client.query<Ledger>(statement,args)).rows : await query<Ledger>(statement,args);
  const lines = ledger.entries.filter(entry=>entry.year<=year && entry.amount>0);
  const total = lines.reduce((sum,entry)=>sum+entry.amount,0);
  const knownNext = ledger.entries.find(entry=>entry.year===year+1)?.amount ?? 0;
  const upcoming = member.status==="active" && year+1>=firstAutomaticDuesYear && (member.paid_through ?? 0)<year+1
    ? Math.max(0,(ledger.billed_next ? 0 : annualMembershipDues)+knownNext) : 0;
  return {member,year,lines,total,upcoming,statusVersion:ledger.status_version,reconciled:ledger.reconciled,current:member.status==="active" && total===0};
}

const outstandingTerms = `
    with entries as (
      select company_id,year,amount from membership_dues_ledger
      where ($1::uuid is null or company_id=$1) and year<=$3
      union all ${annualYears}
    ), terms as (select company_id,year,sum(amount) as due from entries group by company_id,year having sum(amount)>0)`;

export async function membershipDuesReport(year: number) {
  return query(`${outstandingTerms},
    balances as (select company_id,sum(due) as due from terms group by company_id)
    select m.status,count(*)::int as total,
      count(*) filter(where m.status='active' and coalesce(b.due,0)=0)::int as paid,
      count(*) filter(where m.status='active' and b.due>0)::int as due,
      coalesce(sum(b.due),0)::bigint as outstanding
    from memberships m left join balances b on b.company_id=m.company_id group by m.status`,
  [null,firstAutomaticDuesYear,year,annualMembershipDues]);
}

export function outstandingDuesByYear() {
  return query<{year:number|null; due:string; members:number}>(`${outstandingTerms}
    select year,coalesce(sum(due),0) as due,count(distinct company_id)::int as members
    from terms group by grouping sets ((year),()) order by year desc nulls first`,
  [null,firstAutomaticDuesYear,fiscalYear(),annualMembershipDues]);
}

export type OutstandingDuesRow = {
  serial:string; company:string; status:string; years:number[]; due:string;
  request_id:string|null; renewal_stage:string|null;
};

export function outstandingDues(member: string, status: string, limit: number | null, offset: number) {
  return query<OutstandingDuesRow>(`${outstandingTerms},
    balances as (
      select company_id,array_agg(year order by year) as years,sum(due) as due from terms group by company_id
    )
    select m.serial,c.name as company,m.status,b.years,b.due,renewal.id as request_id,
      case when renewal.state='issuing' then 'Paid; issuing'
        when payment.stage in ('recorded','reviewed','risk review') then 'Payment under review'
        when payment.stage in ('created','started') then 'Checkout in progress'
        when payment.stage='credited' then 'Paid'
        when exists (select 1 from membership_dues_changes d where d.company_id=m.company_id
          and d.kind='receipt' and d.state in ('review','approval')) then 'Cash receipt under review'
        when renewal.kind='dues-settlement' then 'Settlement offered'
        when renewal.id is not null then 'Awaiting payment'
      end as renewal_stage
    from balances b join memberships m on m.company_id=b.company_id join companies c on c.id=b.company_id
    left join lateral (
      select r.id,r.state,r.kind from requests r left join membership_dues_changes change on change.request_id=r.id
      where r.company_id=b.company_id and (r.kind='renewal' and r.state in ('payment','issuing')
        or r.kind='dues-settlement' and r.state='payment' and change.state='approved' and change.expires_at>now())
      order by (r.kind='renewal') desc,r.created_at desc,r.id limit 1
    ) renewal on true
    left join lateral (
      select p.stage from request_payments p where p.request_id=renewal.id
        and (p.active_online or p.stage in ('recorded','reviewed','credited'))
      order by p.created_at desc,p.id limit 1
    ) payment on true
    where strpos(m.serial,$5)>0 and ($6='' or m.status=$6)
    order by b.due desc,m.serial limit $7 offset $8`,
    [null,firstAutomaticDuesYear,fiscalYear(),annualMembershipDues,member,status,limit,offset]);
}

export async function materializeAnnualDues(client: PoolClient, companyId: string, year: number) {
  await client.query(`insert into membership_dues_ledger(company_id,year,amount,kind)
    select $1,annual.year,annual.amount,'annual' from (${annualYears}) annual on conflict do nothing`,
  [companyId,firstAutomaticDuesYear,year,annualMembershipDues]);
}

export function renewalLines(row: Pick<PortalRequest,"data"|"year"|"amount">): DuesLine[] {
  return Array.isArray(row.data.dues) ? row.data.dues.map(line=>({year:Number(line.year),amount:Number(line.amount)})) :
    [{year:row.year,amount:row.amount}];
}

export async function openRenewal(client: PoolClient, companyId: string, except?: string) {
  const {rows:[row]} = await client.query<{id:string}>(`select id from requests where company_id=$1
    and kind='renewal' and state in ('payment','issuing') and id is distinct from $2::uuid order by year limit 1`,[companyId,except ?? null]);
  return row;
}

export async function renewalPayable(client: PoolClient, row: PortalRequest) {
  const balance = await membershipBalance(row.company_id,client);
  if (!balance || balance.member.status!=="active") return false;
  if (!Array.isArray(row.data.dues)) {
    // Older checkouts used a single yearly fee. Honor them if that term has no ledger activity.
    const used = await client.query("select 1 from membership_dues_ledger where company_id=$1 and year=$2 limit 1",[row.company_id,row.year]);
    return !used.rowCount && (balance.member.paid_through ?? 0)<row.year;
  }
  return renewalLines(row).every(line=>balance.lines.some(due=>due.year===line.year && due.amount===line.amount));
}

export async function postDuesEntries(client: PoolClient, companyId: string, lines: DuesLine[],
  kind: "opening" | "receipt" | "waiver" | "payment" | "settlement", changeId?: string, paymentId?: string) {
  if (!lines.length) return;
  await client.query(`insert into membership_dues_ledger(company_id,year,kind,amount,change_id,payment_id)
    select $1,year,$2,amount,$3,$4 from unnest($5::int[],$6::int[]) as lines(year,amount)`,
  [companyId,kind,changeId ?? null,paymentId ?? null,lines.map(line=>line.year),lines.map(line=>line.amount)]);
}

export async function creditRenewalDues(client: PoolClient, row: PortalRequest, paymentId: string) {
  check(row.company_id,"Membership record unavailable.",409);
  const companyId = row.company_id;
  if (!Array.isArray(row.data.dues)) {
    await postDuesEntries(client,companyId,renewalLines(row),"opening");
    await client.query("update memberships set paid_through=greatest(paid_through,$2) where company_id=$1",[companyId,row.year]);
  } else {
    await materializeAnnualDues(client,companyId,fiscalYear());
  }
  await postDuesEntries(client,companyId,renewalLines(row).map(line=>({...line,amount:-line.amount})),"payment",undefined,paymentId);
  if (!Array.isArray(row.data.dues)) return true;
  const balance = await membershipBalance(companyId,client);
  if (!balance?.current || row.year!==balance.year) return false;
  const existing = await client.query("select 1 from certificates where company_id=$1 and kind in ('membership','renewal') and expires_on>=$2::date limit 1",
    [companyId,`${balance.year}-06-30`]);
  return !existing.rowCount;
}

export function reminderWindow(now: Date) {
  const date = isoDate(now);
  const june = /^\d{4}-06-(01|08|15|22|29)$/.test(date);
  const july = date.endsWith("-07-01");
  return june || july ? {date,june,july} : null;
}

export async function cancelRenewal(account: Account, id: string) {
  return transaction(async client=>{
    const {rows:[row]} = await client.query<PortalRequest>("select * from requests where id=$1 and kind='renewal' for update",[idString(id)]);
    check(account.kind==="member" && row?.company_id===account.company_id && row.state==="payment","This renewal cannot be canceled.",403);
    const pending = await client.query("select 1 from request_payments where request_id=$1 and (active_online or stage in ('recorded','reviewed','credited'))",[row.id]);
    check(!pending.rowCount,"Resolve the payment in progress before canceling this renewal.",409);
    await client.query("update requests set state='declined',updated_at=now() where id=$1",[row.id]);
    await client.query("insert into audit(request_id,company_id,actor,role,action) values($1,$2,$3,'member','Unpaid renewal canceled')",[row.id,row.company_id,account.id]);
    return {path:"/portal/home"};
  });
}
