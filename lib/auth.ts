import { createHash, randomBytes, randomInt, scryptSync, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import nodemailer from "nodemailer";
import type { PoolClient } from "pg";
import { cache } from "react";
import type SMTPTransport from "nodemailer/lib/smtp-transport";
import { type Account, appOrigin, check, checkField, checkFields, InputError, isSuperAdmin, manualTesting, portalAccountAllowed, portalMode, query, transaction } from "./db";
import { actionFieldIssues } from "./action-validation";
import { canManageCashFees } from "./cash-settings";
import { validEmail } from "./field-validation";

const sessionCookie = "bc_session";
const challengeCookie = "bc_challenge";
const applicationCookie = "bc_application";
const sessionMaxAge = 43200;
type CookieStore = Awaited<ReturnType<typeof cookies>>;
const digest = (input: string) => createHash("sha256").update(input).digest("hex");
const token = () => randomBytes(32).toString("base64url");
const cookie = { httpOnly: true, sameSite: "lax" as const, path: "/", secure: appOrigin().startsWith("https:") };
const columns = "a.id,a.username,a.name,a.email,a.email_verified,a.kind,a.roles,a.office,a.company_id,a.must_change,a.enabled";
const portalIdentity = `((a.kind in ('member','applicant') and a.username=$1)
  or (a.kind='member' and a.email_verified and lower(a.email)=$1))`;
const fakeHash = "0".repeat(97);
export { validEmail } from "./field-validation";
export function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  return salt + ":" + scryptSync(password, salt, 32).toString("hex");
}
function matches(password: string, hash: string | null) {
  const [salt, expected] = (hash || fakeHash).split(":");
  const candidate = scryptSync(password, salt, 32);
  return Boolean(expected && /^[a-f0-9]{64}$/.test(expected) && timingSafeEqual(candidate, Buffer.from(expected, "hex")));
}
export function minimumPasswordLength(kind?: Account["kind"]) {
  return kind === "staff" ? 8 : 12;
}
export function newPassword(value: unknown, minimum = minimumPasswordLength()) {
  checkField(typeof value === "string" && value.length >= minimum && value.length <= 128,"password",
    `Use a password between ${minimum} and 128 characters.`);
  return value;
}
export const temporaryPassword = () => randomBytes(18).toString("base64url");
export async function rateLimit(scope: string, key: string, maximum: number, interval = "15 minutes") {
  const [row] = await query<{ attempts: number }>(`
    insert into throttle values ($1,1,now()+$2::interval) on conflict(id) do update
    set attempts=case when throttle.until_at<now() then 1 else throttle.attempts+1 end,
    until_at=case when throttle.until_at<now() then excluded.until_at else throttle.until_at end returning attempts`,
  [scope + ":" + digest(key), interval]);
  check(row.attempts <= maximum, "Too many attempts. Please try again later.", 429);
}
const mailFrom = () => process.env.MAIL_FROM || "info@banglacraft.org";
export function mailConfigured() { return !!(process.env.SMTP_URL || process.env.PORTAL_TEST === "1"); }
export async function mail(to: string, subject: string, body: string, replyTo?: string, client?: PoolClient) {
  if (process.env.PORTAL_TEST === "1") {
    const sql = "insert into dev_mail(recipient,subject,body,reply_to) values ($1,$2,$3,$4)";
    const parameters = [to,subject,body,replyTo ?? null];
    if (client) await client.query(sql,parameters);
    else await query(sql,parameters);
    return;
  }
  check(mailConfigured(), "Email delivery is currently unavailable.", 503);
  await nodemailer.createTransport(process.env.SMTP_URL!, {
    connectionTimeout: 6000, greetingTimeout: 6000, socketTimeout: 8000,
  } as SMTPTransport.Options).sendMail({ to, from: mailFrom(), subject, text: body, replyTo: replyTo && {name:"",address:replyTo} });
}
async function accountFromSession(name: string, guest: boolean) {
  const value = (await cookies()).get(name)?.value;
  if (!value) return undefined;
  return (await query<Account>(`select ${columns} from sessions s join accounts a on a.id=s.account_id
    where s.token=$1 and s.expires>now() and a.enabled and (a.kind='guest')=$2
      and (a.kind not in ('applicant','member') or a.email_verified)
      and (a.kind<>'member' or s.email_code_verified)`, [digest(value),guest]))[0];
}
export const currentAccount = cache(() => accountFromSession(sessionCookie,false));
export async function duesPopupSessionKey() {
  const value = (await cookies()).get(sessionCookie)?.value;
  return value ? digest(value).slice(0,24) : undefined;
}
export const currentGuestAccount = () => accountFromSession(applicationCookie,true);
export async function requireGuestAccount() {
  const account = await currentGuestAccount();
  check(account,"Open the application from the browser where you started it.",401);
  return account;
}
export async function requireAccount(scope: "portal" | "staff-accounts" | "fees" = "portal") {
  const account = await currentAccount();
  check(account, "Please sign in to continue.", 401);
  check(portalAccountAllowed(account), "This account cannot use the portal.",403);
  check(!account.must_change, "Change your temporary password before continuing.", 403);
  check(scope === "fees" ? canManageCashFees(account) : isSuperAdmin(account) === (scope === "staff-accounts"),
    "You do not have access to this area.",403);
  return account;
}
export function accountHome(account: Account) {
  if (account.must_change) return "/portal/password";
  if (isSuperAdmin(account)) return "/portal/staff";
  return account.kind === "staff" ? "/portal/office" : "/portal/home";
}
async function recordSession(client: PoolClient, jar: CookieStore, account: Account, raw: string, emailCodeVerified: boolean) {
  const old = jar.get(sessionCookie)?.value;
  if (old) await client.query("delete from sessions where token=$1", [digest(old)]);
  await client.query("delete from sessions where expires<now()");
  await client.query(`insert into sessions(token,account_id,expires,email_code_verified)
    values($1,$2,now()+$3::int*interval '1 second',$4)`, [digest(raw),account.id,sessionMaxAge,emailCodeVerified]);
}
function sessionResponse(jar: CookieStore, account: Account, raw: string) {
  jar.set(sessionCookie, raw, { ...cookie, maxAge:sessionMaxAge });
  jar.delete(challengeCookie);
  return { path:accountHome(account) };
}
async function startSession(account: Account) {
  const raw = token();
  const jar = await cookies();
  await transaction(async client => {
    if (account.kind === "applicant") {
      const { rowCount } = await client.query("select id from accounts where id=$1 and kind='applicant' and enabled and email_verified for update", [account.id]);
      check(rowCount, "Please sign in again.", 401);
    }
    await recordSession(client,jar,account,raw,false);
  });
  return sessionResponse(jar,account,raw);
}
async function challenge(account: Account, kind: "login" | "member-login" | "recovery", passwordHash?: string) {
  check(account.email && validEmail(account.email) && (account.kind !== "member" || account.email_verified),
    "Contact Banglacraft to verify your registered email.",403);
  const raw = token();
  const proof = String(randomInt(100000, 1000000));
  const test = manualTesting();
  const [attempt] = await query(`insert into challenges(token,account_id,kind,proof,test_code,expires)
    select $1,id,$3,$4,$5,now()+interval '10 minutes' from accounts
    where id=$2 and enabled and kind=$6 and email=$7 and (kind<>'member' or email_verified)
      and ($8::text is null or password=$8) for update returning token`,
    [digest(raw),account.id,kind,digest(raw+proof),test ? proof : null,account.kind,account.email,passwordHash ?? null]);
  check(attempt,"Your account changed. Please try again.",401);
  if (!test) {
    try {
      await mail(account.email, "Banglacraft verification code", `Your verification code is ${proof}. It expires in 10 minutes.`);
    } catch {
      await query("delete from challenges where token=$1", [digest(raw)]);
      throw new InputError("The verification email could not be sent. Please try again later.", 503);
    }
  }
  (await cookies()).set(challengeCookie, raw, { ...cookie, maxAge: 600 });
}
export async function manualVerificationCode(reset: boolean) {
  if (!manualTesting()) return;
  const raw = (await cookies()).get(challengeCookie)?.value;
  if (!raw) return;
  const [row] = await query<{ test_code: string | null }>(`select test_code from challenges
    where token=$1 and kind=any($2::text[]) and expires>now() and attempts<6`, [digest(raw),reset ? ["recovery"] : ["login","member-login"]]);
  return row?.test_code || undefined;
}
export async function signIn(body: Record<string, unknown>, address: string, staffOnly = false) {
  const identity = String(body.username || "").trim().toLowerCase();
  const password = String(body.password || "").slice(0, 129);
  await rateLimit("login-ip", address, 50);
  await rateLimit(staffOnly ? "login-staff" : "login-user", identity.slice(0,180), 10);
  const emailLogin = staffOnly && validEmail(identity);
  checkField(!staffOnly || emailLogin || /^[a-z0-9][a-z0-9._-]{7,63}$/.test(identity),"username",
    "Enter your work email address or a username of at least eight characters.", 401);
  const lookup = !staffOnly ? portalIdentity : emailLogin
    ? "a.kind='staff' and a.username=$1" : "a.kind='staff' and lower(a.staff_username)=$1";
  const [account] = await query<Account & { password: string }>(
    `select ${columns},a.password from accounts a where ${lookup} and a.enabled order by a.email_verified desc limit 1`, [identity.slice(0,180)]);
  const valid = matches(password, account?.password);
  checkField(account && valid && (!staffOnly || account.roles.length > 0),"password",
    staffOnly ? "The email address or username and password did not match." : "The username or password is incorrect.", 401);
  if (staffOnly) return startSession(account);
  check(portalAccountAllowed(account), "Sign-in for this account is currently unavailable.", 403);
  if (account.kind === "applicant" && account.email_verified) return startSession(account);
  await challenge(account,account.kind === "member" ? "member-login" : "login",account.password);
  return { path: "/portal/code" };
}
export async function register(body: Record<string, unknown>, address: string) {
  check(portalMode() === "full", "Online membership applications are currently unavailable.", 503);
  check(mailConfigured(), "Email verification is currently unavailable.", 503);
  await rateLimit("register", address, 6, "1 hour");
  const email = String(body.email || "").trim().toLowerCase();
  const password = newPassword(body.password);
  checkFields(actionFieldIssues("register",{email}));
  const [account] = await query<Account>(`insert into accounts(username,name,email,password,must_change,enabled,kind)
    select $1,$1,$1,$2,false,true,'applicant'
    where not exists (select 1 from accounts where lower(email)=$1 and email_verified and enabled)
    on conflict(username) do nothing returning *`, [email,hashPassword(password)]);
  checkField(account,"email","If you already have an account, sign in or recover your password.",409);
  await challenge(account, "login");
  return { path: "/portal/code" };
}
export async function recovery(body: Record<string, unknown>, address: string) {
  check(portalMode() !== "closed", "Password recovery is available once member sign-in opens.", 503);
  const username = String(body.username || "").trim().toLowerCase().slice(0, 180);
  await rateLimit("recovery-ip", address, 15);
  await rateLimit("recovery-user", username, 4);
  const [account] = await query<Account>(`select ${columns} from accounts a
    where ${portalIdentity} and a.enabled and (a.email_verified or a.kind='applicant')
    order by a.email_verified desc limit 1`, [username]);
  if (account && portalAccountAllowed(account)) await challenge(account, "recovery");
  return { path: "/portal/code?reset=1" };
}
export async function verifyCode(body: Record<string, unknown>, address: string) {
  await rateLimit("verify-ip", address, 50);
  const jar = await cookies();
  const raw = jar.get(challengeCookie)?.value;
  const code = String(body.code || "");
  checkField(/^[0-9]{6}$/.test(code),"code","Enter the six-digit verification code.");
  checkField(raw,"code","This code is invalid or has expired. Request a new code.");
  const challengeToken = digest(raw);
  const session = token();
  const result = await transaction(async client => {
    const { rows: [account] } = await client.query<Account>(`select ${columns} from accounts a
      join challenges c on c.account_id=a.id where c.token=$1 and a.enabled for update of a`,[challengeToken]);
    if (!account || !portalAccountAllowed(account) || !["member","applicant"].includes(account.kind)) return undefined;
    const { rows: [attempt] } = await client.query(`update challenges set attempts=attempts+1
      where token=$1 and attempts<6 and expires>now() returning *`, [challengeToken]);
    if (!attempt || attempt.proof !== digest(raw+code)) return undefined;
    const member = account.kind === "member";
    if (member && !account.email_verified) return undefined;
    if (attempt.kind !== "recovery" && attempt.kind !== (member ? "member-login" : "login")) return undefined;
    if (attempt.kind === "recovery") {
      const password = newPassword(body.password);
      await client.query("update accounts set password=$2,must_change=false where id=$1", [account.id,hashPassword(password)]);
      await client.query("delete from sessions where account_id=$1", [account.id]);
      account.must_change = false;
    }
    if (account.kind === "applicant") {
      await client.query("update accounts set email_verified=true where id=$1", [account.id]);
    }
    await client.query("delete from challenges where account_id=$1", [account.id]);
    await recordSession(client,jar,account,session,member);
    return account;
  });
  checkField(result,"code","This code is invalid or has expired. Request a new code.",401);
  return sessionResponse(jar,result,session);
}
export async function changePassword(body: Record<string, unknown>) {
  const account = await currentAccount();
  check(account, "Please sign in.", 401);
  const value = newPassword(body.password,minimumPasswordLength(account.kind));
  const old = String(body.current || "").slice(0, 128);
  const jar = await cookies();
  const current = jar.get(sessionCookie)?.value;
  check(current,"Please sign in.",401);
  const session = token();
  await transaction(async client => {
    const { rows: [record] } = await client.query<{ password: string }>(`select a.password from accounts a
      join sessions s on s.account_id=a.id where a.id=$1 and a.enabled and s.token=$2 and s.expires>now() for update of a`,
    [account.id,digest(current)]);
    check(record,"Please sign in.",401);
    checkField(matches(old,record.password),"current","Enter the current password.");
    checkField(old!==value,"password","Choose a password different from your current password.");
    await client.query("update accounts set password=$2,must_change=false where id=$1", [account.id,hashPassword(value)]);
    await client.query("delete from sessions where account_id=$1", [account.id]);
    await client.query("delete from challenges where account_id=$1", [account.id]);
    await recordSession(client,jar,account,session,account.kind === "member");
  });
  return sessionResponse(jar,{ ...account,must_change:false },session);
}
export async function signOut(backOffice = false) {
  const jar = await cookies();
  const value = jar.get(sessionCookie)?.value;
  const [account] = value ? await query<{ kind:Account["kind"] }>(
    "delete from sessions s using accounts a where s.token=$1 and s.account_id=a.id returning a.kind",
    [digest(value)],
  ) : [];
  jar.delete(sessionCookie);
  jar.delete(challengeCookie);
  return { path: backOffice || account?.kind==="staff" ? "/backoffice" : "/" };
}
