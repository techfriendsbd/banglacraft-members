import { publishRequestUpdates, takeRequestUpdates } from "./request-realtime";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import homepage from "../content/homepage.json";
import { drizzle } from "drizzle-orm/node-postgres";
import { sql } from "drizzle-orm";
import { Pool, type PoolClient, type QueryResultRow } from "pg";
import { signatureLimit } from "./field-validation";
import { cashPaymentState, certificatePaymentState, defaultTariff, defaultTariffEffective, fiscalYear, gatewayCertificateFees, prepaidCertificateFees } from "./catalog";

const globalDb = globalThis as typeof globalThis & { banglacraftPool?: Pool };
const pool = globalDb.banglacraftPool ??= new Pool({ max: 12, connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5000 });
const db = drizzle(pool);
let ready: Promise<void> | undefined;

export function migrate() {
  return ready ??= db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(41723061)`);
    // Seed once, including when an operator later removes every entry.
    const existing = await tx.execute<{present:boolean}>(sql`select to_regclass('homepage') is not null as present`);
    const firstInstall = !existing.rows[0].present;
    let seed = homepage;
    if (firstInstall) {
      await tx.execute(sql`
        create table homepage (
          id uuid primary key default gen_random_uuid(),
          section text not null check (section in ('slider','members','partners')),
          position integer not null,
          title text not null, bangla text not null, alt text not null, href text not null,
          contain boolean not null, visible boolean not null default true,
          photo bytea not null, mime text not null,
          revision integer not null default 1, updated_by uuid,
          unique (section,position) deferrable initially deferred
        )
      `);
    } else {
      // Replace only the untouched six-slide set from release 6e75d66.
      await tx.execute(sql`select pg_advisory_xact_lock(41723064)`);
      const previous = await tx.execute(sql`
        delete from homepage where section='slider' and (
          select count(*)=6 and bool_and(revision=1 and updated_by is null)
            and bool_or(alt='4th International Jute and Handicrafts Fair, 25–29 April 2024')
          from homepage where section='slider'
        ) returning id
      `);
      seed = previous.rows.length ? homepage.filter(item=>item.section==="slider") : [];
    }
    for (const [position,item] of seed.entries()) {
      const photo = await readFile(join(process.cwd(),"content/homepage",item.file));
      await tx.execute(sql`insert into homepage(section,position,title,bangla,alt,href,contain,photo,mime)
        values (${item.section},${position},${item.title},${item.bangla},${item.alt},${item.href},${item.contain},${photo},'image/webp')`);
    }
    await tx.execute(sql`
      create table if not exists companies (
        id uuid primary key default gen_random_uuid(), name text not null,
        profile jsonb not null default '{}', signature uuid
      );
      create table if not exists public_resources (
        id text primary key, legacy_path text unique, mime text not null, data bytea not null
      );
      create table if not exists news (
        id text primary key, legacy_path text unique, title text not null, body text not null,
        day date not null, event_date date, venue text not null default '',
        published boolean not null default false, deleted boolean not null default false,
        images text[] not null default '{}', links jsonb not null default '[]',
        photo bytea, photo_mime text, photo_alt text not null default '',
        revision integer not null default 1, updated_by uuid
      );
      create index if not exists news_public_date on news(day desc, id desc) where published and not deleted;
      create table if not exists memberships (
        serial text primary key check (serial ~ '^[0-9]{4}$'),
        company_id uuid not null unique references companies(id),
        category text, status text not null default 'unverified', paid_through integer,
        enrolled_on date
      );
      alter table memberships add column if not exists ordinary_on date;
      create table if not exists cash_buyers (
        id uuid primary key default gen_random_uuid(),
        company_id uuid not null references memberships(company_id),
        buyer text not null, buyer_address text not null, bank text not null, bank_address text not null
      );
      create index if not exists cash_buyers_by_company on cash_buyers(company_id,lower(buyer),id);
      create table if not exists accounts (
        id uuid primary key default gen_random_uuid(), username text not null unique,
        name text not null, email text, email_verified boolean not null default false,
        password text, must_change boolean not null default true, enabled boolean not null default false,
        kind text not null, roles text[] not null default '{}', office text,
        company_id uuid references companies(id), created_at timestamptz not null default now()
      );
      alter table accounts add column if not exists staff_id text;
      create unique index if not exists unique_staff_id on accounts(lower(staff_id))
        where kind='staff' and staff_id is not null;
      alter table accounts add column if not exists staff_username text;
      alter table accounts add column if not exists phone text;
      do $$
      begin
        if not exists (select 1 from pg_constraint where conrelid='accounts'::regclass and conname='accounts_staff_username_format_check') then
          alter table accounts drop constraint if exists accounts_staff_username_check;
          alter table accounts add constraint accounts_staff_username_format_check
            check (staff_username ~ '^[A-Za-z0-9][A-Za-z0-9._-]{7,63}$');
        end if;
        if not exists (select 1 from pg_constraint where conrelid='accounts'::regclass and conname='accounts_superadmin_exclusive_check') then
          alter table accounts add constraint accounts_superadmin_exclusive_check
            check (not ('superadmin'=any(roles)) or (kind='staff' and roles=array['superadmin']::text[] and office is null));
        end if;
      end $$;
      create unique index if not exists unique_staff_username on accounts(lower(staff_username))
        where kind='staff' and staff_username is not null;
      create unique index if not exists active_account_email on accounts(lower(email))
        where email_verified and enabled and email is not null;
      create table if not exists sessions (
        token text primary key, account_id uuid not null references accounts(id),
        expires timestamptz not null
      );
      alter table sessions add column if not exists email_code_verified boolean not null default false;
      create table if not exists challenges (
        token text primary key, account_id uuid not null references accounts(id),
        kind text not null, proof text not null, attempts int not null default 0, expires timestamptz not null
      );
      create table if not exists throttle (
        id text primary key, attempts int not null, until_at timestamptz not null
      );
      alter table challenges add column if not exists test_code text;
      create table if not exists requests (
        id uuid primary key default gen_random_uuid(), kind text not null, state text not null default 'draft',
        account_id uuid not null references accounts(id), company_id uuid references companies(id),
        data jsonb not null default '{}', summary jsonb not null default '{}', signature uuid,
        amount integer not null default 0, year integer not null,
        created_at timestamptz not null default now(), updated_at timestamptz not null default now()
      );
      create index if not exists request_queue on requests(state,updated_at);
      create index if not exists request_owner on requests(account_id,created_at);
      drop index if exists open_renewal;
      create unique index if not exists pending_renewal_by_term on requests(company_id,year)
        where kind='renewal' and state in ('payment','issuing');
      create index if not exists request_company on requests(company_id,created_at);
      alter table requests add column if not exists submitted_at timestamptz;
      alter table requests add column if not exists submitted_data jsonb;
      create table if not exists staff_signature_versions (
        id bigint generated always as identity primary key,
        staff_id uuid not null references accounts(id), uploaded_by uuid not null references accounts(id),
        mime text not null check (mime in ('image/jpeg','image/png')),
        content bytea not null check (octet_length(content) between 1 and 5242879),
        created_at timestamptz not null default now()
      );
      create index if not exists staff_signature_owner on staff_signature_versions(staff_id,id desc);
      create table if not exists request_signers (
        request_id uuid not null references requests(id) on delete cascade,
        office text not null check (office in ('secretary','president')),
        step text not null check (step in ('reviewer','approver','renewal')),
        signature_version bigint not null references staff_signature_versions(id),
        primary key (request_id,office)
      );
      create table if not exists staff_signing_settings (
        id integer primary key check (id=1),
        activated_by uuid not null references accounts(id), activated_at timestamptz not null default now()
      );
      create table if not exists assets (
        id uuid primary key default gen_random_uuid(), request_id uuid references requests(id),
        company_id uuid references companies(id), category text not null, name text not null,
        mime text not null, content bytea not null, created_at timestamptz not null default now()
      );
      create index if not exists asset_requests on assets(request_id);
      create table if not exists payments (
        id uuid primary key default gen_random_uuid(), request_id uuid not null references requests(id),
        channel text not null, stage text not null, amount integer not null,
        reference text, gateway_id text unique, receipt_date date, actors jsonb not null default '{}',
        created_at timestamptz not null default now(), settled_at timestamptz, refunded_at timestamptz
      );
      create unique index if not exists cash_reference on payments(lower(reference)) where channel='cash';
      create unique index if not exists one_credited_payment on payments(request_id) where stage='credited';
      create index if not exists payment_requests on payments(request_id);
      alter table payments alter column request_id drop not null;
      alter table payments add column if not exists checkout_company_id uuid references companies(id);
      alter table payments add column if not exists gateway_test_amount integer check (gateway_test_amount between 10 and 99);
      do $$
      begin
        if not exists (select 1 from pg_constraint where conrelid='payments'::regclass and conname='payment_scope_check') then
          alter table payments add constraint payment_scope_check
            check ((request_id is null) <> (checkout_company_id is null));
        end if;
      end $$;
      create table if not exists payment_allocations (
        payment_id uuid not null references payments(id),
        request_id uuid not null references requests(id),
        amount integer not null check (amount > 0),
        primary key (payment_id,request_id)
      );
      create index if not exists allocation_requests on payment_allocations(request_id);
      create table if not exists membership_sandbox_attempts (
        transaction_id text primary key, request_id uuid not null references requests(id) on delete cascade,
        amount integer not null check (amount > 0), verified_at timestamptz,
        risk_level integer check (risk_level in (0,1))
      );
      create index if not exists membership_sandbox_request on membership_sandbox_attempts(request_id,verified_at desc);
      create or replace view request_payments as
        select lines.*, channel='online' and (stage='risk review' or
          (stage in ('created','started') and created_at>now()-interval '1 hour')) as active_online
        from (
          select id,request_id,channel,stage,amount,reference,receipt_date,created_at,settled_at,refunded_at
          from payments where request_id is not null
          union all
          select p.id,a.request_id,p.channel,p.stage,a.amount,p.reference,p.receipt_date,p.created_at,p.settled_at,p.refunded_at
          from payment_allocations a join payments p on p.id=a.payment_id
        ) lines;
      create table if not exists certificates (
        id uuid primary key default gen_random_uuid(), request_id uuid unique references requests(id),
        company_id uuid not null references companies(id), kind text not null, company_name text not null,
        serial text not null, issued_on date not null, expires_on date, historical boolean not null default false,
        document bytea not null
      );
      create index if not exists certificate_company on certificates(company_id);
      create table if not exists audit (
        id bigint generated always as identity primary key, request_id uuid references requests(id),
        company_id uuid references companies(id), actor uuid references accounts(id),
        role text not null, action text not null, detail jsonb not null default '{}',
        created_at timestamptz not null default now()
      );
      create index if not exists audit_requests on audit(request_id,id);
      create index if not exists audit_company on audit(company_id,id);
      create table if not exists membership_dues_changes (
        id uuid primary key default gen_random_uuid(),
        company_id uuid not null references memberships(company_id),
        kind text not null check (kind in ('opening','activate','deactivate','receipt','waiver','settlement')),
        state text not null default 'review' check (state in ('review','approval','approved','rejected','revoked')),
        details jsonb not null, snapshot jsonb not null,
        operator_id uuid not null references accounts(id),
        reviewer_id uuid references accounts(id), approver_id uuid references accounts(id),
        created_at timestamptz not null default now(), decided_at timestamptz,
        request_id uuid unique references requests(id), token_hash text unique, expires_at timestamptz,
        email_state text check (email_state in ('sending','sent','uncertain'))
      );
      create index if not exists membership_dues_change_company on membership_dues_changes(company_id,created_at desc);
      create table if not exists membership_dues_status (
        id bigint generated always as identity primary key,
        company_id uuid not null references memberships(company_id),
        change_id uuid not null unique references membership_dues_changes(id),
        previous_status text not null, status text not null, changed_on date not null
      );
      create index if not exists membership_dues_status_company on membership_dues_status(company_id,changed_on,id);
      create table if not exists membership_dues_ledger (
        id bigint generated always as identity primary key,
        company_id uuid not null references memberships(company_id),
        year integer not null check (year between 1996 and 9999),
        kind text not null check (kind in ('annual','opening','receipt','waiver','payment','settlement')),
        amount integer not null check (amount <> 0),
        change_id uuid references membership_dues_changes(id), payment_id uuid references payments(id),
        created_at timestamptz not null default now()
      );
      create index if not exists membership_dues_ledger_company on membership_dues_ledger(company_id,year);
      create unique index if not exists membership_dues_annual_once on membership_dues_ledger(company_id,year) where kind='annual';
      create unique index if not exists membership_dues_payment_once on membership_dues_ledger(payment_id,year) where payment_id is not null;
      create unique index if not exists membership_dues_receipt_once on membership_dues_changes(lower(details->>'reference'))
        where kind='receipt' and state='approved';
      create table if not exists membership_dues_reminders (
        company_id uuid not null references memberships(company_id),
        account_id uuid not null references accounts(id),
        scheduled_on date not null,
        state text not null check (state in ('sending','sent','uncertain')),
        created_at timestamptz not null default now(),
        primary key (company_id,scheduled_on)
      );

      create table if not exists notifications (
        id bigint generated always as identity primary key, account_id uuid not null references accounts(id),
        message text not null, request_id uuid references requests(id), created_at timestamptz not null default now(),
        read_at timestamptz
      );
      create index if not exists notification_account on notifications(account_id,id);
      create table if not exists fee_versions (
        id uuid primary key default gen_random_uuid(), effective date not null, bands jsonb not null,
        state text not null, actor uuid references accounts(id), created_at timestamptz not null default now()
      );
      create unique index if not exists unique_published_fee on fee_versions(effective) where state='published';
      create table if not exists cash_declaration_settings (
        id int primary key check (id=1), percentage int not null check (percentage between 0 and 99)
      );
      create table if not exists historical_receipts (
        id uuid primary key default gen_random_uuid(), company_id uuid not null references companies(id),
        reference text not null unique, year int not null, amount int not null, receipt_date date not null
      );
      create table if not exists dev_mail (
        id bigint generated always as identity primary key, recipient text not null,
        subject text not null, body text not null, created_at timestamptz not null default now()
      );
      alter table dev_mail add column if not exists reply_to text;
    `);
    // Carry over the approved applicant's uploaded signature for the same representative.
    await tx.execute(sql`
      with eligible as (
        select distinct on (c.id) c.id,r.id as request_id,asset.id as signature
        from memberships m join companies c on c.id=m.company_id
        join accounts a on a.company_id=c.id and a.username=m.serial
        join requests r on r.company_id=c.id and r.account_id=a.id and r.kind='membership' and r.state='issued'
        join certificates cert on cert.request_id=r.id and cert.company_id=c.id and cert.kind='membership'
        join lateral (
          select id from assets where request_id=r.id and category='signature'
            and (company_id is null or company_id=c.id)
            and mime in ('image/jpeg','image/png') and octet_length(content) between 1 and ${signatureLimit-1}
            and created_at<=r.updated_at order by created_at desc,id desc limit 1
        ) asset on true
        where c.signature is null and a.kind='member' and a.enabled and a.email_verified
          and a.name=r.data->>'representative' and lower(a.email)=lower(r.data->>'email')
          and not exists (
            select 1 from audit h where h.company_id=c.id and h.created_at>=r.updated_at and (
              h.action='Authorized signature adopted from membership'
              or (h.action='Profile approved' and h.detail->>'representativeChanged'='true')
              or (h.action='Member record updated' and h.detail#>>'{before,representative}' is distinct from
                h.detail#>>'{after,representative}')
            )
          )
        order by c.id,cert.issued_on desc,r.created_at desc,r.id
      ), linked as (
        update companies c set signature=eligible.signature from eligible
        where c.id=eligible.id and c.signature is null
        returning c.id,c.signature,eligible.request_id
      )
      insert into audit(request_id,company_id,role,action,detail)
      select request_id,id,'system','Authorized signature adopted from membership',jsonb_build_object('signature',signature)
      from linked
    `);
    // Complete the original published tariff only when its first 27 bands match the circular.
    await tx.execute(sql`
      with restored as (
        update fee_versions set bands=${JSON.stringify(defaultTariff)}::jsonb
        where effective=${defaultTariffEffective}::date and state='published'
          and bands=${JSON.stringify(defaultTariff.slice(0,27))}::jsonb
        returning id
      )
      insert into audit(role,action,detail)
      select 'system','Cash Incentive tariff completed',
        jsonb_build_object('version',id,'previousBandCount',27,'bandCount',${defaultTariff.length}::int)
      from restored
    `);
    await tx.execute(sql`update requests set state=${certificatePaymentState} where state='letter-payment'`);
    // Move unpaid certificates from the former review-first workflow back to member payment.
    await tx.execute(sql`
      with fee(kind,amount) as (
        values ${sql.join([...prepaidCertificateFees].map(([kind,amount])=>sql`(${kind}::text,${amount}::int)`),sql`, `)}
      ), unpaid as (
        select r.id,r.state,fee.amount from requests r join fee on fee.kind=r.kind
        where r.state in ('operator','reviewer','approver','payment','issuing')
          and not exists (select 1 from certificates where request_id=r.id)
          and not exists (select 1 from payments where request_id=r.id and amount=fee.amount
            and channel='online' and stage='credited' and gateway_id is not null and settled_at is not null)
        for update of r
      ), awaiting_payment as (
        update requests r set state=${certificatePaymentState},amount=unpaid.amount,summary=r.summary-'review',updated_at=now()
        from unpaid where r.id=unpaid.id
        returning r.id,r.company_id,r.account_id,r.amount,unpaid.state as previous_state
      ), reset_signing as (
        delete from request_signers where request_id in (select id from awaiting_payment)
      ), history as (
        insert into audit(request_id,company_id,role,action,detail)
        select id,company_id,'system','Payment required before review',
          jsonb_build_object('fromState',previous_state,'toState',${certificatePaymentState}::text,'amount',amount)
        from awaiting_payment
      )
      insert into notifications(account_id,request_id,message)
      select account_id,id,'Pay the certificate fee to send your request to the Back Office for review.' from awaiting_payment
    `);
    // A document approved under the former free workflow may still be waiting for issuance.
    await tx.execute(sql`
      with awaiting_payment as (
        update requests r set state='payment',amount=fee.amount,updated_at=now()
        from (values ${sql.join([...gatewayCertificateFees].filter(([kind]) => !prepaidCertificateFees.has(kind)).map(([kind,amount])=>sql`(${kind}::text,${amount}::int)`),sql`, `)}) as fee(kind,amount)
        where r.kind=fee.kind and r.state='issuing' and r.amount=0
        returning r.id,r.company_id,r.account_id,r.amount
      ), history as (
        insert into audit(request_id,company_id,role,action,detail)
        select id,company_id,'system','Approved, payment requested',
          jsonb_build_object('fromState','issuing','toState','payment','amount',amount) from awaiting_payment
      )
      insert into notifications(account_id,request_id,message)
      select account_id,id,'Your request was approved. Payment is due.' from awaiting_payment
    `);
  }).catch((error) => { ready = undefined; throw error; });
}
export async function query<T extends QueryResultRow = QueryResultRow>(statement: string, params: unknown[] = []) {
  await migrate();
  return (await pool.query<T>(statement, params)).rows;
}
export async function transaction<T>(work: (client: PoolClient) => Promise<T>) {
  await migrate();
  const client = await pool.connect();
  let result: T;
  let updates: Set<string> | undefined;
  try {
    await client.query("begin");
    result = await work(client);
    await client.query("commit");
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    updates = takeRequestUpdates(client);
    client.release();
  }
  await publishRequestUpdates(updates);
  return result;
}

export const staffingRoles = ["vendor","admin","operator","reviewer","approver"] as const;
export type Role = (typeof staffingRoles)[number] | "superadmin";
export type Account = {
  id: string; username: string; name: string; email: string | null; email_verified: boolean;
  kind: "member" | "applicant" | "staff" | "guest"; roles: Role[]; office: string | null;
  company_id: string | null; must_change: boolean; enabled: boolean;
};
export type PortalRequest = {
  id: string; kind: string; state: string; account_id: string; company_id: string | null;
  data: Record<string, string | boolean | Record<string, string>[]>; summary: Record<string, string | number>;
  signature: string | null; amount: number; year: number; created_at: Date; updated_at: Date;
  submitted_at?: Date | null; submitted_data?: PortalRequest["data"] | null;
  guest_application?: boolean;
};
export const hasRole = (account: Account, ...roles: Role[]) => account.kind === "staff" && roles.some(role => account.roles.includes(role));
export const isSuperAdmin = (account: Account) => hasRole(account,"superadmin");
export const restricted = (account: Account, kind: string) => kind === "cash-incentive" && account.kind === "staff" &&
  (account.office === "president" || (account.office !== "secretary" && hasRole(account,"approver") &&
    !hasRole(account,"operator","reviewer","admin","vendor")));
export function mayRead(account: Account, request: PortalRequest) {
  return account.kind === "staff" ? !isSuperAdmin(account) && !["draft",cashPaymentState,certificatePaymentState].includes(request.state) :
    request.account_id === account.id || (account.company_id !== null && account.company_id === request.company_id);
}
export async function verifiedCertificatePayment(client: PoolClient, id: string, amount: number) {
  if (amount <= 0) return false;
  const paid = await client.query(`select 1 from payments where request_id=$1 and channel='online'
    and stage='credited' and amount=$2 and gateway_id is not null and settled_at is not null`,[id,amount]);
  return paid.rows.length > 0;
}
export function reference(id: string) { return `BC-${id.slice(0, 8).toUpperCase()}`; }
export function isoDate(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}
export class InputError extends Error {
  constructor(message: string, public status = 400, public fields?:import("./field-validation").FieldIssue[]) { super(message); }
}
export function check(condition: unknown, message: string, status = 400): asserts condition {
  if (!condition) throw new InputError(message, status);
}
export function checkField(condition:unknown, name:string, message:string, status=400): asserts condition {
  if (!condition) throw new InputError(message,status,[{name,message}]);
}
export function checkFields(issues:import("./field-validation").FieldIssue[]) {
  if (issues.length) throw new InputError("Check the highlighted fields.",400,issues);
}
export function idString(value: unknown) {
  check(typeof value === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value), "Record not found.", 404);
  return value;
}
export function appOrigin() { return process.env.APP_ORIGIN || "http://127.0.0.1:3000"; }
export function portalMode() {
  if (process.env.PORTAL_OPEN === "1") return "full";
  if (process.env.PORTAL_CASH_INCENTIVE === "1") return "cash-incentive";
  return process.env.PORTAL_TEST === "1" ? "full" : "closed";
}
export function portalAccountAllowed(account: Account) {
  if (account.kind === "staff") return account.roles.length > 0;
  if (account.kind === "guest") return false;
  const mode = portalMode();
  return account.kind === "applicant" ? mode === "full" : mode !== "closed";
}
export function requestOpen(kind: string) {
  const mode = portalMode();
  return kind === "membership" || mode === "full" || (mode === "cash-incentive" && (kind === "cash-incentive" || kind === "profile"));
}
export const manualTesting = () => process.env.PORTAL_TEST === "1" && process.env.PORTAL_MANUAL_TEST === "1" &&
  /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(appOrigin());
