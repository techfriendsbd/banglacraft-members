import { createHash, randomBytes } from "node:crypto";
import { expect, test } from "@playwright/test";
import pg from "pg";

test("Back Office reports and dashboard share staff access and print all filtered rows", async ({browser,request},testInfo) => {
  const db = new pg.Pool({connectionString:process.env.DATABASE_URL});
  const base = testInfo.project.use.baseURL!;
  const tag = randomBytes(6).toString("hex");
  const ids:string[] = [];
  const companies:string[] = [];
  const sessions:string[] = [];

  async function account(kind:"staff"|"member",roles:string[] = [],company?:string) {
    const {rows:[row]} = await db.query(`insert into accounts(username,name,kind,roles,company_id,email_verified,enabled,must_change)
      values($1,$2,$3,$4,$5,true,true,false) returning id`,[`report-${tag}-${roles[0] || kind}`,`Report ${roles[0] || kind}`,kind,roles,company ?? null]);
    ids.push(row.id);
    return row.id as string;
  }
  async function signedIn(id:string) {
    const token = randomBytes(32).toString("base64url");
    const digest = createHash("sha256").update(token).digest("hex");
    await db.query("insert into sessions(token,account_id,expires,email_code_verified) values($1,$2,now()+interval '1 hour',true)",[digest,id]);
    sessions.push(digest);
    const context = await browser.newContext({baseURL:base});
    await context.addCookies([{name:"bc_session",value:token,url:base,httpOnly:true}]);
    return context;
  }

  const start = "2034-01-01";
  const end = "2034-01-31";
  const range = `start=${start}&end=${end}`;
  const report = "/portal/reports";
  try {
    const {rows} = await db.query(`insert into companies(name) values('Report Test Crafts'),('Report Test Exports') returning id`);
    companies.push(...rows.map(row=>row.id));
    const [company,other] = companies;
    const {rows:free} = await db.query<{serial:string}>(`select lpad(n::text,4,'0') as serial from generate_series(1000,9999) n
      where not exists (select 1 from memberships m where m.serial=lpad(n::text,4,'0')) order by n desc limit 2`);
    const [serial,otherSerial] = free.map(row=>row.serial);
    await db.query(`insert into memberships(serial,company_id,status) values($1,$2,'active'),($3,$4,'active')`,[serial,company,otherSerial,other]);
    const member = await account("member",[],company);
    const operator = await account("staff",["operator"]);
    const reviewer = await account("staff",["reviewer"]);
    const approver = await account("staff",["approver"]);
    await db.query(`insert into requests(kind,state,account_id,company_id,year,created_at,updated_at)
      select 'profile','reviewer',$1,$2,2034,'2033-12-20 00:00+06','2034-01-25 00:00+06' from generate_series(1,32)`,[member,company]);
    await db.query(`insert into audit(request_id,company_id,actor,role,action,detail,created_at)
      select id,company_id,$2,'operator','Forwarded','{"fromState":"operator","toState":"reviewer"}','2034-01-05 00:00+06'
      from requests where account_id=$1`,[member,operator]);
    const {rows:[returned,issued,renewal,declined]} = await db.query(`insert into requests
      (kind,state,account_id,company_id,year,amount,summary,created_at,updated_at)
      values ('profile','corrections',$1,$2,2034,0,'{}','2033-12-20','2034-01-30'),
        ('cash-incentive','issued',$1,$2,2034,800,'{"reference":"REPORT-ISSUED-2034"}','2033-12-19 00:00+06','2034-01-06 00:00+06'),
        ('renewal','payment',$1,$2,2034,5000,'{}','2034-01-01','2034-01-01'),
        ('cash-incentive','declined',$1,$2,2034,0,'{}','2033-12-22','2034-01-08') returning id`,[member,company]);
    await db.query(`insert into audit(request_id,actor,role,action,detail,created_at) values
      ($1,$4,'operator','Corrections requested','{"note":"First report note"}','2034-01-02'),
      ($1,$5,'member','Submitted','{"fromState":"corrections","toState":"operator"}','2034-01-04'),
      ($1,$4,'operator','Corrections requested','{"note":"Latest report note"}','2034-01-07'),
      ($2,$5,'member','Submitted','{"toState":"operator"}','2033-12-20 00:00+06'),
      ($2,$4,'operator','Forwarded','{"fromState":"operator","toState":"reviewer"}','2033-12-22 00:00+06'),
      ($2,$6,'reviewer','Forwarded','{"fromState":"reviewer","toState":"approver"}','2033-12-25 00:00+06'),
      ($2,$7,'approver','Approved','{"fromState":"approver","toState":"issuing"}','2034-01-05 00:00+06'),
      ($2,null,'system','Certificate released','{}','2034-01-06 00:00+06'),
      ($3,$7,'approver','Declined','{"toState":"declined"}','2034-01-08')`,[returned.id,issued.id,declined.id,operator,member,reviewer,approver]);
    await db.query(`insert into certificates(request_id,company_id,kind,company_name,serial,issued_on,document)
      values($1,$2,'cash-incentive','Report Test Crafts',$3,'2034-01-06',$4)`,[issued.id,company,serial,Buffer.from("%PDF-1.4\nSynthetic report fixture\n%%EOF")]);
    await db.query(`insert into membership_dues_ledger(company_id,year,kind,amount) values($1,2026,'opening',5000)`,[company]);
    await db.query(`insert into payments(request_id,channel,stage,amount,reference,receipt_date,settled_at,refunded_at,created_at,gateway_test_amount)
      values($1,'online','credited',800,'Online report payment',null,'2034-01-05 00:00+06',null,'2034-01-05',null),
        ($1,'online','duplicate',800,'01122026',null,null,null,'2034-01-05',null),
        ($1,'online','refunded',100,'Refunded report payment',null,'2033-12-20','2034-01-06','2033-12-20',null),
        ($1,'online','refund due',9000,'Test gateway payment',null,'2034-01-05',null,'2034-01-05',90),
        ($2,'cash','reviewed',5000,'Office report receipt','2034-01-07',null,null,'2034-01-07',null)`,[issued.id,renewal.id]);
    await db.query(`insert into membership_dues_changes(company_id,kind,details,snapshot,operator_id)
      values($1,'receipt','{"reference":"Manual receipt review","date":"2034-01-07"}','{"lines":[{"year":2026,"amount":6000}]}',$2)`,[other,operator]);
    await db.query(`insert into historical_receipts(company_id,reference,year,amount,receipt_date)
      values($1,$3,2034,100,'2034-01-03'),($2,$4,2034,300,'2034-01-04')`,[company,other,`reports-${tag}-1`,`reports-${tag}-2`]);

    expect((await request.get("/api/reports/dues")).status()).toBe(401);
    const memberContext = await signedIn(member);
    expect((await memberContext.request.get(`${report}/pending`)).status()).toBe(404);
    expect((await memberContext.request.get("/portal/dashboard")).status()).toBe(404);
    expect((await memberContext.request.get("/api/reports/dues")).status()).toBe(403);
    await memberContext.close();

    for (const [person,role] of [[operator,"Operator"],[reviewer,"Reviewer"],[approver,"Approver"]]) {
      const staff = await signedIn(person);
      const page = await staff.newPage();
      await page.goto(`/portal/dashboard?${range}`);
      await expect(page.getByRole("heading",{name:"Back Office dashboard"})).toBeVisible();
      const queue = page.getByRole("region",{name:`${role} queue`});
      await expect(queue.getByRole("link",{name:"Open work queue"})).toBeVisible();
      await expect(queue.getByText("Profile update",{exact:true})).toHaveCount(person===reviewer ? 3 : 0);
      await expect(page.getByRole("link",{name:/Reviewer, 32 waiting/})).toHaveAttribute("href","/portal/reports/pending?stage=reviewer");
      await expect(page.getByRole("link",{name:/January 2034.*Service charges ৳700.*Membership fees ৳400/})).toBeVisible();
      await expect(page.getByRole("img",{name:/Payment exceptions pie chart by count.*4 exceptions/})).toBeVisible();
      const countLegend = page.getByRole("list",{name:"Exceptions by count"});
      await expect(countLegend.getByRole("link",{name:/Duplicate payment.*25%/})).toHaveAttribute("href","/portal/reports/payments?issue=duplicate");
      if (person===operator) {
        await page.getByRole("button",{name:"Amount",exact:true}).click();
        await expect(page.getByRole("img",{name:/Payment exceptions pie chart by amount.*৳11,890/})).toBeVisible();
        await expect(page.getByRole("list",{name:"Exceptions by amount"}).getByRole("link",{name:/Cash receipt awaiting review.*৳6,000.*50.5%/})).toBeVisible();
        await page.screenshot({path:testInfo.outputPath("dashboard-desktop.png"),fullPage:true});
        await page.setViewportSize({width:390,height:844});
        await page.getByRole("button",{name:"Use dark mode"}).click();
        await expect(page.locator("html")).toHaveAttribute("data-theme","dark");
        expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);
        const fromBox = (await page.getByLabel("From",{exact:true}).boundingBox())!;
        const throughBox = (await page.getByLabel("Through",{exact:true}).boundingBox())!;
        expect(fromBox.x+fromBox.width).toBeLessThanOrEqual(throughBox.x);
        await page.screenshot({path:testInfo.outputPath("dashboard-mobile.png"),fullPage:true});
        await page.getByLabel("From",{exact:true}).fill("01/12/2033");
        await page.getByRole("button",{name:"Apply dates"}).click();
        await expect(page).toHaveURL(/start=2033-12-01.*#trends/);
        await expect(page.getByRole("link",{name:/December 2033.*Service charges ৳100/})).toBeVisible();
        await page.setViewportSize({width:1280,height:720});
      }
      await page.goto(`${report}/pending?${range}&stage=reviewer`);
      await expect(page.getByRole("heading",{name:"Pending requests and ageing"})).toBeVisible();
      await expect(page.locator("tbody tr")).toHaveCount(30);
      await expect(page.locator("tbody tr").first()).toContainText("05/01/2034");
      await page.getByRole("link",{name:"Next page"}).click();
      await expect(page.locator("tbody tr")).toHaveCount(2);
      await page.getByRole("link",{name:"Print / Save PDF"}).click();
      await expect(page.locator("tbody tr")).toHaveCount(32);
      await expect(page.getByRole("navigation",{name:"Report pages"})).toHaveCount(0);
      if (person===operator) await page.pdf({path:testInfo.outputPath("reports-a4.pdf"),preferCSSPageSize:true,printBackground:true});
      expect((await staff.request.get(`/api/reports/dues?member=${serial}`)).status()).toBe(200);
      await page.goto(`${report}/documents?${range}&q=report-issued-2034&member=${serial}`);
      await expect(page.locator("tbody")).toContainText("Report approver");
      const pdfLink = page.getByRole("link",{name:"Download PDF"});
      await expect(pdfLink).toHaveCount(person===approver ? 0 : 1);
      if (person!==approver) expect((await staff.request.get((await pdfLink.getAttribute("href"))!)).headers()["content-type"]).toBe("application/pdf");
      await staff.close();
    }

    const office = await signedIn(operator);
    const page = await office.newPage();
    await page.goto(report);
    await expect(page.getByRole("navigation",{name:"Back Office reports"}).getByRole("link")).toHaveCount(8);
    await page.goto(`${report}/payments?${range}`);
    await expect(page.getByRole("row",{name:/Office report receipt/})).toContainText("Cash receipt awaiting confirmation");
    await expect(page.getByRole("row",{name:/Manual receipt review/})).toContainText("৳6,000");
    await page.getByLabel("Payment reference").fill("01122026");
    await page.getByRole("button",{name:"Apply filters"}).click();
    await expect(page.locator("tbody tr")).toHaveCount(1);
    await expect(page.locator("tbody")).toContainText("Duplicate payment");
    await page.goto(`${report}/dues?member=${serial}`);
    await expect(page.locator("tbody")).toContainText("Payment under review");
    const csv = await office.request.get(`/api/reports/dues?member=${serial}`);
    expect(await csv.text()).toContain(`"${serial}","Report Test Crafts","active","2026","5000","Payment under review"`);
    await page.goto(`${report}/corrections?${range}&repeated=1`);
    await expect(page.locator("tbody")).toContainText("Latest report note");
    await expect(page.locator("tbody tr")).toHaveCount(1);
    await page.goto(`${report}/services?${range}&service=cash-incentive`);
    expect(await page.locator("tbody td").allTextContents()).toEqual(["Cash Incentive Certificate","0","1","1","17","2","3","11"]);
    await page.goto(`${report}/monthly?${range}`);
    expect(await page.locator("tbody td").allTextContents()).toEqual(["January 2034","৳700","৳400","৳1,100"]);
    await page.goto(`${report}/members?${range}&sort=fees-desc`);
    expect(await page.locator("tbody tr td:first-child").allTextContents()).toEqual([otherSerial,serial]);
    await page.getByLabel("Sort by").selectOption("total-desc");
    await page.getByRole("button",{name:"Apply filters"}).click();
    await expect(page.locator("tbody tr").first()).toContainText("Report Test Crafts");
    await office.close();
  } finally {
    await db.query("delete from sessions where token=any($1::text[])",[sessions]);
    await db.query("delete from audit where request_id in (select id from requests where account_id=any($1::uuid[]))",[ids]);
    await db.query("delete from certificates where company_id=any($1::uuid[])",[companies]);
    await db.query("delete from payments where request_id in (select id from requests where account_id=any($1::uuid[]))",[ids]);
    await db.query("delete from requests where account_id=any($1::uuid[])",[ids]);
    await db.query("delete from historical_receipts where company_id=any($1::uuid[])",[companies]);
    await db.query("delete from membership_dues_ledger where company_id=any($1::uuid[])",[companies]);
    await db.query("delete from membership_dues_changes where company_id=any($1::uuid[])",[companies]);
    await db.query("delete from accounts where id=any($1::uuid[])",[ids]);
    await db.query("delete from memberships where company_id=any($1::uuid[])",[companies]);
    await db.query("delete from companies where id=any($1::uuid[])",[companies]);
    await db.end();
  }
});
