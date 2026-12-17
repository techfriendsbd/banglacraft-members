import { mail, mailConfigured } from "./auth";
import { fiscalYear, moneyLabel } from "./catalog";
import { appOrigin, isoDate, query, transaction } from "./db";
import { promoteAssociateMembers } from "./membership-category";
import { duesTerm, firstAutomaticDuesYear, materializeAnnualDues, membershipBalance, reminderWindow } from "./membership-dues";

type Recipient = {id:string;email:string;company_id:string;serial:string;name:string};
async function activeRecipients() {
  return query<Recipient>(`select distinct on (m.company_id) a.id,a.email,m.company_id,m.serial,c.name
    from memberships m join accounts a on a.company_id=m.company_id join companies c on c.id=m.company_id
    where m.status='active' and a.kind='member' and a.enabled and a.email_verified and a.email is not null
    order by m.company_id,a.created_at desc,a.id`);
}

async function reminder(recipient: Recipient, date: Date) {
  const window = reminderWindow(date);
  if (!window) return null;
  const balance = await membershipBalance(recipient.company_id,undefined,date);
  if (balance?.member.status!=="active") return null;
  const arrears = balance.lines.filter(line=>line.year<balance.year);
  const upcoming = window.june ? balance.upcoming : 0;
  if (!upcoming && !arrears.length) return null;
  return {recipient,date:window.date,upcoming,year:balance.year,arrears};
}

export async function previewDuesReminders(date: Date) {
  if (!reminderWindow(date)) return [];
  const deliveries = [];
  for (const recipient of await activeRecipients()) {
    const message = await reminder(recipient,date);
    if (message) deliveries.push(message);
  }
  return deliveries;
}

async function billDues(date: Date) {
  const year = fiscalYear(date);
  if (year<firstAutomaticDuesYear) return;
  const companies = await query<{company_id:string}>("select company_id from memberships order by company_id");
  for (const {company_id:companyId} of companies) {
    await transaction(async client=>{
      await client.query("select 1 from memberships where company_id=$1 for update",[companyId]);
      await materializeAnnualDues(client,companyId,year);
    });
  }
}

export async function sendDuesReminders(now: Date) {
  if (!reminderWindow(now) || !mailConfigured()) return;
  for (const recipient of await activeRecipients()) {
    const entry = await reminder(recipient,now);
    if (!entry) continue;
    const [claimed] = await query(`insert into membership_dues_reminders(company_id,account_id,scheduled_on,state)
      select m.company_id,a.id,$2::date,'sending' from accounts a join memberships m on m.company_id=a.company_id
      where a.id=$1 and a.enabled and a.email_verified and a.email=$3 and m.status='active'
      on conflict do nothing returning account_id`,[recipient.id,entry.date,recipient.email]);
    if (!claimed) continue;
    const upcoming = entry.upcoming ? [`Upcoming · ${duesTerm(entry.year+1)} · ৳${moneyLabel(entry.upcoming)} payable from July 1`] : [];
    const arrears = entry.arrears.map(line=>`Long overdue · ${duesTerm(line.year)} · ৳${moneyLabel(line.amount)}`);
    let state = "sent";
    try {
      await mail(recipient.email,"Banglacraft membership dues",
        `Membership ${recipient.serial}\n\n${[...upcoming,...arrears].join("\n")}\n\nReview your balance at ${appOrigin()}/portal/home.`);
    } catch {
      // SMTP may have accepted the message before a connection error. Leave it for staff review.
      state = "uncertain";
    }
    await query("update membership_dues_reminders set state=$3 where company_id=$1 and scheduled_on=$2",
      [recipient.company_id,entry.date,state]);
  }
}

export function startMembershipJobs() {
  const runtime = globalThis as typeof globalThis & { banglacraftMembershipTimer?: ReturnType<typeof setInterval> };
  if (runtime.banglacraftMembershipTimer) return;
  const duesAutomation = process.env.MEMBERSHIP_DUES_AUTOMATION==="1";
  let promoted = "", billed = "", reminded = "", running = false;
  async function tick() {
    if (running) return;
    const now = new Date(), date = isoDate(now);
    const hour = Number(new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Dhaka",hour:"2-digit",hourCycle:"h23"}).format(now));
    running = true;
    try {
      if (promoted!==date) {
        await promoteAssociateMembers(now);
        promoted = date;
      }
      if (duesAutomation && billed!==date) {
        await billDues(now);
        billed = date;
      }
      if (duesAutomation && reminded!==date && hour>=9 && reminderWindow(now) && mailConfigured()) {
        await sendDuesReminders(now);
        reminded = date;
      }
    } catch (error) {
      console.error("Membership automation could not finish",error);
    } finally {
      running = false;
    }
  }
  runtime.banglacraftMembershipTimer = setInterval(()=>void tick(),15*60_000).unref();
  void tick();
}
