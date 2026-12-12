import { createHash, randomBytes } from "node:crypto";
import type { PoolClient } from "pg";
import { mail, mailConfigured } from "./auth";
import { fiscalYear, moneyLabel } from "./catalog";
import { appOrigin, check, checkField, hasRole, idString, isoDate, query, transaction, type Account, type PortalRequest } from "./db";
import { validDate } from "./field-validation";
import { duesTerm, firstAutomaticDuesYear, fullDuesGateway, materializeAnnualDues, membershipBalance, postDuesEntries, type DuesLine } from "./membership-dues";

export const duesChangeLabels = {
  opening:"Reconcile opening balance", activate:"Activate membership", deactivate:"Deactivate membership",
  receipt:"Clear dues by offline payment", waiver:"Clear dues by waiver", settlement:"Offer inactive-member settlement",
} as const;
type Kind = keyof typeof duesChangeLabels;
type Balance = NonNullable<Awaited<ReturnType<typeof membershipBalance>>>;
type Details = { reason: string; reference?: string; date?: string; lines?: DuesLine[]; amount?: number; year?: number; waive?: boolean; email?: string };
type Change = {
  id: string; company_id: string; kind: Kind; state: string; details: Details; snapshot: {status:string; lines:DuesLine[]; statusVersion:string};
  operator_id: string; reviewer_id: string | null; approver_id: string | null; request_id: string | null;
  email_state: string | null; expires_at: Date | null; paid?: boolean;
};

const snapshot = (balance: Balance) => ({status:balance.member.status,lines:balance.lines,statusVersion:balance.statusVersion});
const matches = (change: Pick<Change,"snapshot">, balance: Balance) => change.snapshot.status===balance.member.status && change.snapshot.statusVersion===balance.statusVersion &&
  JSON.stringify(change.snapshot.lines.map(line=>[line.year,line.amount]))===JSON.stringify(balance.lines.map(line=>[line.year,line.amount]));
const digest = (token: string) => createHash("sha256").update(token).digest("hex");
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;

async function contact(client: PoolClient, companyId: string) {
  const {rows:[member]} = await client.query<Account>(`select * from accounts where company_id=$1 and kind='member'
    and email_verified and email is not null order by enabled desc,created_at desc,id limit 1`,[companyId]);
  return member;
}

function openingEntries(value: unknown) {
  const input = String(value || "").trim();
  if (!input) return [];
  const rows = input.split(/\r?\n/);
  checkField(rows.length<=80,"lines","Enter up to 80 verified opening entries.");
  const current = fiscalYear();
  const seen = new Set<number>();
  return rows.map(row=>{
    const match = /^(\d{4})\s+(-?[1-9]\d{0,8})$/.exec(row.trim());
    checkField(match,"lines","Enter a June year and an amount in whole taka on each line. Use a minus sign for a credit.");
    const year = Number(match[1]), amount = Number(match[2]);
    checkField(year>=1996 && year<=Math.max(firstAutomaticDuesYear,current+1) &&
      (amount<0 || year<firstAutomaticDuesYear) && !seen.has(year),
    "lines","Use a different year for each entry. Opening charges must end by June 2027.");
    seen.add(year);
    return {year,amount};
  });
}

async function ensureNoPendingPayment(client: PoolClient, companyId: string, except?: string) {
  const {rowCount} = await client.query(`select 1 from requests r join request_payments p on p.request_id=r.id
    where r.company_id=$1 and r.kind in ('renewal','dues-settlement') and r.id is distinct from $2::uuid
      and (p.active_online or p.stage in ('recorded','reviewed')) limit 1`,[companyId,except ?? null]);
  check(!rowCount,"Resolve the payment in progress before changing these dues.",409);
}

async function ensureReceiptUnused(client: PoolClient, reference: string) {
  await client.query("select pg_advisory_xact_lock(hashtextextended(lower($1),41723063))",[reference]);
  const {rowCount} = await client.query(`select 1 from historical_receipts where lower(reference)=lower($1)
    union all select 1 from payments where channel='cash' and lower(reference)=lower($1)
    union all select 1 from membership_dues_changes where kind='receipt' and state='approved' and lower(details->>'reference')=lower($1)`,[reference]);
  checkField(!rowCount,"reference","This receipt reference is already recorded.",409);
}

async function auditChange(client: PoolClient, change: Change, account: Account, role: string, action: string, detail: object = {}) {
  await client.query("insert into audit(company_id,actor,role,action,detail) values($1,$2,$3,$4,$5)",
    [change.company_id,account.id,role,action,JSON.stringify({change:change.id,kind:change.kind,...detail})]);
}

export async function duesChanges(companyId: string) {
  return query<Change>(`select c.id,c.company_id,c.kind,c.state,c.details,c.snapshot,c.operator_id,c.reviewer_id,c.approver_id,
    c.request_id,c.email_state,c.expires_at,coalesce(r.state='completed',false) as paid
    from membership_dues_changes c left join requests r on r.id=c.request_id
    where c.company_id=$1 order by (c.state in ('review','approval')) desc,c.created_at desc limit 30`,[companyId]);
}

export async function proposeDuesChange(account: Account, body: Record<string, unknown>) {
  check(hasRole(account,"operator"),"Only an Operator can propose a membership change.",403);
  const serial = String(body.serial || ""), kind = String(body.kind) as Kind;
  check(Object.hasOwn(duesChangeLabels,kind),"Choose a dues action.");
  const reason = String(body.reason || "").trim();
  checkField(reason.length>=5 && reason.length<=2000,"reason","Enter a reason of 5 to 2,000 characters.");
  await transaction(async client=>{
    const {rows:[member]} = await client.query<{company_id:string}>("select company_id from memberships where serial=$1",[serial]);
    const balance = await membershipBalance(member?.company_id ?? null,client);
    check(balance,"Membership record unavailable.",404);
    const companyId = balance.member.company_id;
    const details: Details = {reason};
    if (kind==="opening" || kind==="receipt") {
      details.reference = String(body.reference || "").trim();
      checkField(details.reference.length>0 && details.reference.length<=120,"reference","Enter the ledger or receipt reference.");
    }
    if (kind==="opening") details.lines = openingEntries(body.lines);
    if (kind==="receipt" || kind==="waiver") check(balance.total>0,"There are no outstanding dues to clear.",409);
    if (kind==="receipt") {
      details.date = String(body.date || "");
      checkField(validDate(details.date) && details.date<=isoDate(),"date","Enter the receipt date, up to today.");
      await ensureReceiptUnused(client,details.reference!);
    }
    if (kind==="activate") check(balance.member.status!=="active","This membership is already active.",409);
    if (kind==="deactivate") check(balance.member.status!=="inactive","This membership is already inactive.",409);
    if (kind==="settlement") {
      check(balance.member.status==="inactive","Only inactive members can receive a settlement offer.",409);
      const member = await contact(client,companyId);
      check(member?.email,"Verify the member's email before proposing a settlement.",409);
      details.email = member.email;
      details.amount = Number(body.amount);
      details.waive = body.waive===true;
      checkField(/^\d{1,9}$/.test(String(body.amount)) && details.amount>=10,"amount","Enter an amount of at least ৳10 in whole taka.");
      if (details.amount>balance.total) {
        details.year = Number(body.year);
        checkField(Number.isInteger(details.year) && details.year>=1996 && details.year<=balance.year,
          "year","Enter the June year covered by the amount beyond confirmed dues.");
      }
    }
    const {rows:[change]} = await client.query<Change>(`insert into membership_dues_changes(company_id,kind,details,snapshot,operator_id)
      values($1,$2,$3,$4,$5) returning *`,[companyId,kind,JSON.stringify(details),JSON.stringify(snapshot(balance)),account.id]);
    await auditChange(client,change,account,"operator","Membership change proposed",{before:snapshot(balance),details});
  });
  return {path:`/portal/members/${serial}`};
}

export async function decideDuesChange(account: Account, body: Record<string, unknown>) {
  const id = idString(body.id), action = String(body.action);
  check(["review","approve","reject","revoke","resend"].includes(action),"Choose a valid decision.");
  return transaction(async client=>{
    const {rows:[change]} = await client.query<Change>("select * from membership_dues_changes where id=$1 for update",[id]);
    check(change,"Membership change unavailable.",404);
    const role = change.state==="review" ? "reviewer" : "approver";
    check(hasRole(account,role) && account.id!==change.operator_id &&
      (role==="reviewer" || account.id!==change.reviewer_id),"Only the assigned approval stage may act, using a different staff account.",403);
    const {rows:[member]} = await client.query<{serial:string}>("select serial from memberships where company_id=$1",[change.company_id]);
    const path = `/portal/members/${member.serial}`;
    if (action==="revoke" || action==="resend") {
      check(change.kind==="settlement" && change.state==="approved","This settlement is unavailable.",409);
      await client.query("select 1 from memberships where company_id=$1 for update",[change.company_id]);
      const paid = await client.query("select 1 from requests where id=$1 and state='completed'",[change.request_id]);
      check(!paid.rowCount,"This settlement is already paid.",409);
      if (action==="resend") return {path,mailId:id};
      const note = String(body.note || "").trim().slice(0,2000);
      checkField(note.length>=5,"note","Enter the reason for revoking this link.");
      await client.query("update membership_dues_changes set state='revoked',token_hash=null where id=$1",[id]);
      await auditChange(client,change,account,role,"Settlement link revoked",{note});
      return {path};
    }
    check(change.state==="review" || change.state==="approval","This decision has already been made.",409);
    if (action==="reject") {
      const note = String(body.note || "").trim().slice(0,2000);
      checkField(note.length>=5,"note","Enter the reason for rejecting this change.");
      await client.query(`update membership_dues_changes set state='rejected',decided_at=now(),
        reviewer_id=case when state='review' then $2 else reviewer_id end,
        approver_id=case when state='approval' then $2 else approver_id end where id=$1`,[id,account.id]);
      await auditChange(client,change,account,role,"Membership change rejected",{note});
      return {path};
    }
    if (action==="review") {
      check(change.state==="review","This change is already reviewed.",409);
      await client.query("update membership_dues_changes set state='approval',reviewer_id=$2 where id=$1",[id,account.id]);
      await auditChange(client,change,account,role,"Membership change reviewed");
      return {path};
    }

    check(change.state==="approval","Review must be completed before approval.",409);
    const companyId = change.company_id;
    const balance = await membershipBalance(companyId,client);
    check(balance && matches(change,balance),"The membership or balance changed after submission. Reject this change and submit a new one.",409);
    const {kind,details} = change;
    await ensureNoPendingPayment(client,companyId);
    await materializeAnnualDues(client,companyId,balance.year);
    let requestId: string | null = null;
    if (kind==="opening") await postDuesEntries(client,companyId,details.lines ?? [],"opening",id);
    if (kind==="activate" || kind==="deactivate") {
      const status = kind==="activate" ? "active" : "inactive";
      await client.query("update memberships set status=$2 where company_id=$1",[companyId,status]);
      await client.query("insert into membership_dues_status(company_id,change_id,previous_status,status,changed_on) values($1,$2,$3,$4,$5)",
        [companyId,id,balance.member.status,status,isoDate()]);
      await materializeAnnualDues(client,companyId,balance.year);
    }
    if (kind==="receipt" || kind==="waiver") {
      if (kind==="receipt") await ensureReceiptUnused(client,details.reference!);
      await postDuesEntries(client,companyId,balance.lines.map(line=>({...line,amount:-line.amount})),kind,id);
    }
    if (kind==="settlement") {
      const member = await contact(client,companyId);
      check(member?.email===details.email,"The verified email changed. Submit a new settlement offer.",409);
      check(fullDuesGateway(),"Full-price membership checkout is unavailable.",503);
      check(mailConfigured(),"Email delivery is currently unavailable.",503);
      const open = await client.query(`select 1 from membership_dues_changes c join requests r on r.id=c.request_id
        where c.company_id=$1 and c.kind='settlement' and c.state='approved' and r.state='payment' limit 1`,[companyId]);
      check(!open.rowCount,"Revoke the existing settlement before approving another.",409);
      const {rows:[request]} = await client.query<{id:string}>(`insert into requests(kind,state,account_id,company_id,amount,year,summary)
        values('dues-settlement','payment',$1,$2,$3,$4,$5) returning id`,
      [member?.id,companyId,details.amount,balance.year,JSON.stringify({duesChange:id})]);
      requestId = request.id;
    }
    await client.query("update membership_dues_changes set state='approved',approver_id=$2,decided_at=now(),request_id=$3 where id=$1",[id,account.id,requestId]);
    const after = await membershipBalance(companyId,client);
    await auditChange(client,change,account,role,"Membership change approved",{before:change.snapshot,after:after && snapshot(after),details,requestId});
    return {path,mailId:requestId ? id : undefined};
  });
}

export async function sendSettlementLink(id: string) {
  const token = randomBytes(32).toString("base64url");
  const delivery = await transaction(async client=>{
    const {rows:[change]} = await client.query<Change>("select * from membership_dues_changes where id=$1 and state='approved' for update",[id]);
    if (!change?.request_id) return;
    await client.query("select 1 from memberships where company_id=$1 for update",[change.company_id]);
    if (change.email_state==="sending" && change.expires_at && change.expires_at.getTime()>Date.now()+(14*24*60-15)*60_000) return;
    const member = await contact(client,change.company_id);
    if (!member?.email || member.email!==change.details.email) return;
    const {rowCount} = await client.query(`update membership_dues_changes set token_hash=$2,expires_at=now()+interval '14 days',email_state='sending'
      where id=$1 and exists (select 1 from requests where id=request_id and state='payment')`,[id,digest(token)]);
    return rowCount ? {email:member.email,amount:change.details.amount!} : undefined;
  });
  if (!delivery) return;
  let state = "sent";
  try {
    await mail(delivery.email,"Banglacraft membership dues settlement",
      `An approved settlement of ৳${moneyLabel(delivery.amount)} is available. The link expires in 14 days.\n\n${appOrigin()}/dues-settlement/${token}\n\nPayment does not reactivate membership. Contact the Secretariat with any questions.`);
  } catch {
    state = "uncertain";
  }
  await query("update membership_dues_changes set email_state=$2 where id=$1 and token_hash=$3",[id,state,digest(token)]);
}

export async function settlementFromToken(token: string) {
  if (!tokenPattern.test(token)) return;
  const [settlement] = await query<{id:string;amount:number;state:string;expires:string;company_id:string;snapshot:Change["snapshot"]}>(
    `select r.id,r.amount,r.state,c.company_id,c.snapshot,
    (c.expires_at at time zone 'Asia/Dhaka')::date::text as expires
    from membership_dues_changes c join requests r on r.id=c.request_id join memberships m on m.company_id=c.company_id
    join accounts a on a.id=r.account_id
    where c.token_hash=$1 and c.kind='settlement' and c.state='approved' and c.expires_at>now()
      and m.status='inactive' and a.email_verified and a.email=c.details->>'email'`,[digest(token)]);
  if (!settlement) return;
  const {id,amount,state,expires,company_id} = settlement;
  const balance = state==="completed" ? null : await membershipBalance(company_id);
  if (state==="completed" || (balance && matches(settlement,balance))) return {id,amount,state,expires};
}

export async function settlementPayable(client: PoolClient, row: PortalRequest, token?: string) {
  const balance = await membershipBalance(row.company_id,client);
  if (!balance || balance.member.status!=="inactive") return null;
  const {rows:[change]} = await client.query<Change>(`select c.* from membership_dues_changes c
    join accounts a on a.id=$2 where c.request_id=$1 and c.kind='settlement' and c.state='approved'
      and a.email_verified and a.email=c.details->>'email'
      and ($3::text is null or (c.token_hash=$3 and c.expires_at>now()))`,[row.id,row.account_id,token ? digest(token) : null]);
  if (!change || !matches(change,balance) || change.details.amount!==row.amount) return null;
  return {change,balance};
}

export async function creditSettlementDues(client: PoolClient, row: PortalRequest, paymentId: string) {
  const payable = await settlementPayable(client,row);
  check(payable && row.company_id,"This settlement needs reconciliation.",409);
  const {change,balance} = payable;
  const companyId = row.company_id;
  const extra = Math.max(0,row.amount-balance.total);
  const amounts = new Map(balance.lines.map(line=>[line.year,line.amount]));
  if (extra) {
    const year = change.details.year!;
    await postDuesEntries(client,companyId,[{year,amount:extra}],"settlement",change.id);
    amounts.set(year,(amounts.get(year) ?? 0)+extra);
  }
  let remaining = row.amount;
  const paid: DuesLine[] = [], waived: DuesLine[] = [];
  for (const [year,amount] of [...amounts].sort(([a],[b])=>a-b)) {
    const applied = Math.min(remaining,amount);
    remaining -= applied;
    if (applied) paid.push({year,amount:-applied});
    if (amount>applied && change.details.waive) waived.push({year,amount:applied-amount});
  }
  await postDuesEntries(client,companyId,paid,"payment",change.id,paymentId);
  await postDuesEntries(client,companyId,waived,"waiver",change.id);
  const after = await membershipBalance(companyId,client);
  await client.query("insert into audit(company_id,request_id,role,action,detail) values($1,$2,'gateway','Membership settlement credited',$3)",
    [companyId,row.id,JSON.stringify({change:change.id,paymentId,paid,waived,before:change.snapshot,after:after && snapshot(after)})]);
}
