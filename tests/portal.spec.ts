import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import pg from "pg";

const base = process.env.PLAYWRIGHT_BASE_URL || "http://127.0.0.1:3215";
const db = new pg.Pool({ connectionString:process.env.DATABASE_URL });
const fakePdf = Buffer.from("%PDF-1.4\nDevelopment attachment\n%%EOF");
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+XKx0AAAAASUVORK5CYII=","base64");
async function api(context:APIRequestContext, route:string, body:object, status = 200) {
  const result = await context.post(base+"/api/portal/"+route,{ headers:{ origin:base },data:body });
  expect(result.status(),await result.text()).toBe(status);
  return result.json();
}
async function upload(context:APIRequestContext,id:string,category:string,content = fakePdf) {
  const result = await context.post(base+"/api/portal/upload",{ headers:{origin:base}, multipart:{
    id,category,file:{ name:category+(content===png ? ".png" : ".pdf"), mimeType:content===png ? "image/png" : "application/pdf",buffer:content },
  } });
  expect(result.status(),await result.text()).toBe(200);
  return result.json();
}
async function code(email:string) {
  const { rows:[message] } = await db.query("select body from dev_mail where recipient=$1 order by id desc limit 1",[email]);
  if (!message) throw new Error("Synthetic mailbox did not receive the OTP.");
  return message.body.match(/\d{6}/)[0] as string;
}
async function staff(page:Page, identity:string, password = "TestStaff!12345") {
  await page.goto("/backoffice");
  await page.getByLabel("Email address or username").fill(identity);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button",{name:"Sign in to Back Office"}).click();
  await expect(page.getByRole("heading",{name:"Work queue"})).toBeVisible();
}
async function member(page:Page, id:string, email:string) {
  await page.goto("/portal/sign-in");
  await page.getByLabel("Username or member ID").fill(id);
  await page.getByLabel("Password",{exact:true}).fill("TestMember!12345");
  await page.getByRole("button",{name:"Sign in",exact:true}).click();
  await expect(page.getByRole("heading",{name:"Enter your verification code"})).toBeVisible();
  await page.getByLabel("Verification code").fill(await code(email));
  await page.getByRole("button",{name:"Verify and sign in"}).click();
  await expect(page.getByRole("heading",{name:"Change your password"})).toBeVisible();
  await page.getByLabel("Current password").fill("TestMember!12345");
  await expect(page.getByLabel("New password")).toHaveAttribute("minlength","12");
  await page.getByLabel("New password").fill("UpdatedMember!12345");
  await page.getByRole("button",{name:"Change your password"}).click();
  await expect(page.getByRole("heading",{name:"Member overview"})).toBeVisible();
}
test.afterAll(() => db.end());

test("landing page, services, localization, dark mode and mobile navigation",async ({page}) => {
  await page.goto("/");
  await expect(page.getByRole("heading",{name:"Member services for Bangladesh’s craft industry."})).toBeVisible();
  await page.screenshot({path:"test-results/home-desktop.png",fullPage:true});
  await page.getByRole("button",{name:"Switch to Bangla"}).click();
  await expect(page.locator("html")).toHaveAttribute("lang","bn");
  await page.getByRole("button",{name:"Use dark mode"}).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme","dark");
  await page.getByRole("button",{name:"Switch to English"}).click();
  await page.getByRole("button",{name:"Use light mode"}).click();
  await page.setViewportSize({width:390,height:844});
  await page.getByRole("button",{name:"Open navigation"}).click();
  await page.getByRole("navigation",{name:"Main navigation"}).getByRole("link",{name:"Membership"}).click();
  await expect(page.getByRole("heading",{name:"Become a member"})).toBeVisible();
  await expect(page.getByText("৳20,000")).toBeVisible();
  await page.goto("/");
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({path:"test-results/home-mobile.png",fullPage:true});
  await page.getByRole("link",{name:/Certificate of Origin/}).first().click();
  await expect(page.getByRole("heading",{name:"Certificate of Origin"})).toBeVisible();
});

test("back office accepts work emails and usernames of at least eight characters, and rejects member IDs",async ({page}) => {
  await page.goto("/portal/office");
  await expect(page).toHaveURL(/\/backoffice$/);
  await expect(page.getByRole("heading",{name:"Back Office sign-in"})).toBeVisible();
  for (const username of ["0001","VEND001"]) {
    const rejected = await api(page.request,"backoffice-sign-in",{username,password:"TestStaff!12345"},401);
    expect(rejected.error).toContain("at least eight characters");
  }
  await api(page.request,"sign-in",{username:"vendor@example.test",password:"TestStaff!12345"},401);
  await staff(page,"vendor0001");
  await expect(page.getByText("Synthetic Vendor")).toBeVisible();
  await expect(page.getByRole("link",{name:"Fee schedule"})).toBeVisible();
  await expect(page.getByRole("link",{name:"Historical records"})).toHaveCount(0);
  await page.goto("/backoffice");
  await expect(page).toHaveURL(/\/portal\/office$/);
  await page.getByRole("button",{name:"Sign out",exact:true}).click();
  await expect(page).toHaveURL(/\/backoffice$/);
  await staff(page,"VENDOR@example.test");
  await expect(page.getByText("Synthetic Vendor")).toBeVisible();
  await page.goto("/portal/password");
  const passwordField = page.getByLabel("New password");
  await expect(passwordField).toHaveAttribute("minlength","8");
  const shortPassword = await api(page.request,"password",{current:"TestStaff!12345",password:"NewPwd!"},400);
  expect(shortPassword.error).toContain("8 and 128 characters");
  await page.getByLabel("Current password").fill("TestStaff!12345");
  await passwordField.fill("NewPwd!8");
  await expect(passwordField).toHaveAttribute("type","password");
  await page.getByRole("button",{name:"Show password"}).click();
  await expect(passwordField).toHaveAttribute("type","text");
  await expect(passwordField).toHaveValue("NewPwd!8");
  await page.getByRole("button",{name:"Hide password"}).press("Space");
  await expect(passwordField).toHaveAttribute("type","password");
  await expect(page).toHaveURL(/\/portal\/password$/);
  await page.getByRole("button",{name:"Change your password"}).click();
  await expect(page.getByRole("heading",{name:"Work queue"})).toBeVisible();
  await page.getByRole("button",{name:"Sign out",exact:true}).click();
  await expect(page).toHaveURL(/\/backoffice$/);
  await staff(page,"vendor0001","NewPwd!8");
  const signedOut = await api(page.request,"sign-out",{});
  expect(signedOut.path).toBe("/backoffice");
  await page.goto("/portal/office");
  await expect(page.getByRole("heading",{name:"Back Office sign-in"})).toBeVisible();
});

test("Super Admin manages staff accounts and is blocked from workflows and documents",async ({page,browser}) => {
  const operator = await browser.newPage({baseURL:base});
  await staff(operator,"STAFF001");
  await api(operator.request,"staff-accounts",{name:"Unauthorized Staff"},403);
  await operator.close();
  await page.goto("/backoffice");
  await page.getByLabel("Email address or username").fill("superadmin@example.test");
  await page.getByLabel("Password").fill("TestStaff!12345");
  await page.getByRole("button",{name:"Sign in to Back Office"}).click();
  await expect(page.getByRole("heading",{name:"Staff accounts"})).toBeVisible();
  await expect(page.getByRole("link",{name:"Work queue"})).toHaveCount(0);
  const workflow = await page.goto("/portal/office");
  expect(workflow?.status()).toBe(404);
  const sampleId = "00000000-0000-0000-0000-000000000000";
  await api(page.request,"decision",{id:sampleId,action:"advance"},403);
  expect((await page.request.get("/api/files/"+sampleId)).status()).toBe(403);
  await api(page.request,"staff-accounts",{
    name:"Combined test role",email:"combined@example.test",roles:["superadmin","operator"],password:"Synthetic!123",
  },400);
  await page.goto("/portal/staff");
  await page.getByRole("link",{name:"Add staff account"}).click();
  const email = `staff-${Date.now()}@example.test`;
  await page.getByLabel("Full name").fill("Synthetic Staff Account");
  await page.getByLabel("Work email address").fill(email);
  await page.getByLabel("Temporary password").fill("TempPw!8");
  await page.getByRole("checkbox",{name:"Operator",exact:true}).check();
  await page.getByRole("checkbox",{name:"Reviewer",exact:true}).check();
  await page.getByRole("button",{name:"Create staff account"}).click();
  const row = page.getByRole("row",{name:/Synthetic Staff Account/});
  await expect(row).toContainText("Operator, Reviewer");
  await row.getByRole("link",{name:"Synthetic Staff Account"}).click();
  await page.getByRole("checkbox",{name:"Enable sign-in"}).uncheck();
  await page.getByRole("button",{name:"Save staff account"}).click();
  await expect(row).toContainText("Disabled");
  const user = await browser.newPage({baseURL:base});
  await api(user.request,"backoffice-sign-in",{username:email,password:"TempPw!8"},401);
  await user.close();
});

test("fee draft supports editable bands, insertion, removal and blank rows",async ({page}) => {
  await staff(page,"STAFF002");
  await page.getByRole("link",{name:"Fee schedule"}).click();
  const editor = page.getByRole("table",{name:"Fee draft bands"});
  await expect(editor.getByRole("columnheader",{name:"FOB ceiling (USD)"})).toBeVisible();
  await expect(editor.getByRole("columnheader",{name:"Flat service charge (BDT)"})).toBeVisible();
  await expect(editor.getByLabel("FOB ceiling (USD), row 1",{exact:true})).toHaveValue("1000");
  await page.screenshot({path:"test-results/fee-editor.png",fullPage:true});
  await editor.getByRole("button",{name:"Insert band after row 1",exact:true}).click();
  const ceiling = editor.getByLabel("FOB ceiling (USD), row 2",{exact:true});
  await expect(ceiling).toBeFocused();
  await ceiling.fill("3000");
  await page.getByRole("button",{name:"Add band",exact:true}).click();
  await page.getByRole("button",{name:"Save draft"}).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Complete both values in row 2");
  await editor.getByLabel("Flat service charge (BDT), row 2",{exact:true}).fill("500");
  await editor.getByRole("button",{name:"Remove row 3",exact:true}).click();
  await page.getByRole("button",{name:"Save draft"}).click();
  await expect(page.getByRole("status")).toContainText("Fee draft saved");
  await page.getByText(/draft · 27 bands/).click();
  const version = page.locator("details[open]").filter({hasText:"draft · 27 bands"});
  await expect(version.getByRole("row").filter({hasText:"3,000"})).toContainText("500");
  await expect(version.getByRole("cell",{name:"5,000",exact:true})).toHaveCount(0);
  await page.setViewportSize({width:390,height:844});
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test("applicant submits membership, three cash stages, staff approvals, credential delivery and QR verification",async ({browser,page}) => {
  const email = `applicant-${Date.now()}@example.test`;
  await page.goto("/portal/register");
  await page.getByLabel("Your name").fill("Synthetic Applicant");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password",{exact:true}).fill("SyntheticApplicant!12345");
  await page.getByRole("button",{name:"Create an applicant account"}).click();
  await expect(page.getByRole("heading",{name:"Enter your verification code"})).toBeVisible();
  await page.getByLabel("Verification code").fill(await code(email));
  await page.getByRole("button",{name:"Verify and sign in"}).click();
  await page.getByRole("link",{name:"Start application"}).click();
  const fields = { "Registered company name":"Synthetic Basket Exporters","Registered address":"ঢাকা, বাংলাদেশ","Business activities":"বেত ও বাঁশের পণ্য","TIN":"001234","Trade licence number":"TRADE-112","Full name":"Synthetic Applicant","Designation":"Director","Phone number":"+8801700000000" };
  for (const [label,value] of Object.entries(fields)) await page.getByLabel(label,{exact:true}).fill(value);
  await page.getByLabel("Membership category").selectOption("Ordinary");
  await page.getByRole("button",{name:"Save draft"}).click();
  await expect(page).toHaveURL(/\/edit$/);
  const id = page.url().split("/").at(-2)!;
  for (const category of ["application","nid","photo","trade","tin","bank"]) await upload(page.request,id,category);
  const request = "/portal/request/"+id;
  await page.reload();
  await page.getByRole("button",{name:"Submit request",exact:true}).click();
  await expect(page.getByText("Payment due",{exact:true})).toBeVisible();
  const office = await browser.newPage({ baseURL:base });
  await staff(office,"STAFF001");
  await office.goto(request);
  await office.getByLabel("Receipt reference").fill("CASH-"+Date.now());
  await office.getByRole("button",{name:"Send receipt for review"}).click();
  await expect(office.getByText("recorded",{exact:false}).first()).toBeVisible();
  await api(office.request,"decision",{id,action:"advance"},403);
  await office.getByRole("button",{name:"Sign out",exact:true}).click();
  await staff(office,"STAFF002");
  await office.goto(request);
  await office.getByRole("button",{name:"Verify receipt"}).click();
  await office.getByRole("button",{name:"Confirm receipt"}).click();
  await office.getByRole("button",{name:"Send to Reviewer"}).click();
  await office.getByRole("button",{name:"Send to Approver"}).click();
  await office.getByRole("button",{name:"Approve",exact:true}).click();
  await expect.poll(async () => (await db.query("select state from requests where id=$1",[id])).rows[0].state,{timeout:20000}).toBe("issued");
  await office.reload();
  const certLink = await office.getByRole("link",{name:"Download Membership Certificate"}).getAttribute("href");
  expect((await office.request.get(base+certLink)).headers()["content-type"]).toBe("application/pdf");
  const cert = certLink!.split("/").at(-1)!.split("?")[0];
  await page.goto("/verify/"+cert);
  await expect(page.getByText("Synthetic Basket Exporters")).toBeVisible();
  await expect(page.getByText("Valid",{exact:true})).toBeVisible();
  await expect.poll(async () => (await db.query("select count(*)::int as total from dev_mail where recipient=$1 and subject like '%membership credentials%'",[email])).rows[0].total).toBe(1);
  await office.goto("/portal/reports");
  await expect(office.getByRole("heading",{name:"Collections"})).toBeVisible();
  await expect(office.getByText("৳20,000").first()).toBeVisible();
  await office.screenshot({path:"test-results/back-office.png",fullPage:true});
  await office.close();
});

test("Cash Incentive redacts all attachments and identities for a President with overlapping roles",async ({browser,page}) => {
  await member(page,"0001","loom@example.test");
  const operator = await browser.newPage({ baseURL:base });
  await staff(operator,"STAFF001");
  const profileImage = await operator.request.post(base+"/api/portal/member-signature",{headers:{origin:base},multipart:{
    serial:"0001",file:{name:"synthetic.png",mimeType:"image/png",buffer:png},
  }});
  expect(profileImage.status(),await profileImage.text()).toBe(200);
  const data = {
    exporter:"Sample Loom Studio",exporterAddress:"Dhaka",buyer:"CONFIDENTIAL BUYER",buyerAddress:"Private buyer address",
    bank:"CONFIDENTIAL BANK",bankAddress:"Private bank address",contract:"PO-1",contractDate:"2026-07-05",contractValue:"263.49",
    invoice:"INV1",invoiceDate:"2026-07-06",invoiceValue:"263.49",invoiceQuantity:"5 pcs",shipmentDate:"2026-07-07",destination:"Port",
    goods:"Woven mats",goodsQuantity:"5 pcs",goodsValue:"263.49",inputs:"Jute",inputQuantity:"10 kg",inputValue:"1200",
    suppliers:"Private supplier",exp:"EXP-1",expDate:"2026-07-07",expValue:"263.49",proceeds:"263.49",proceedsDate:"2026-07-08",
    prc:"PRC-1",prcDate:"2026-07-09",fob:"263.49",
  };
  const {id} = await api(page.request,"save",{kind:"cash-incentive",data});
  const asset = await upload(page.request,id,"forwarding");
  for (const category of ["order","invoice","exp","packing","lading","shipping","prc"]) await upload(page.request,id,category);
  await api(page.request,"submit",{id});
  const request = "/portal/request/"+id;
  await operator.goto(request);
  await expect(operator.getByText("CONFIDENTIAL BUYER")).toBeVisible();
  const preview = await operator.request.get(base+`/api/files/${id}?type=preview`);
  expect(preview.status(),await preview.text().then(s=>s.slice(0,100))).toBe(200);
  await api(operator.request,"decision",{id,action:"advance",fob:"263.49"});
  const reviewer = await browser.newPage({ baseURL:base });
  await staff(reviewer,"STAFF002");
  await api(reviewer.request,"decision",{id,action:"advance"});
  const president = await browser.newPage({ baseURL:base });
  await staff(president,"STAFF003");
  await president.goto(request);
  await expect(president.getByRole("heading",{name:"Approval summary"})).toBeVisible();
  await expect(president.getByText("USD 263.49")).toBeVisible();
  await expect(president.getByText("৳450")).toBeVisible();
  expect(await president.content()).not.toMatch(/CONFIDENTIAL BUYER|Private buyer address|CONFIDENTIAL BANK|Private supplier/);
  expect((await president.request.get(base+`/api/files/${asset.id}`)).status()).toBe(404);
  expect((await president.request.get(base+`/api/files/${id}?type=preview`)).status()).toBe(404);
  await api(president.request,"decision",{id,action:"edit",data},403);
  await president.getByRole("button",{name:"Approve",exact:true}).click();
  await expect(president.getByText("Payment due",{exact:true})).toBeVisible();
  const { rows:[requestRow] } = await db.query("select state,signature from requests where id=$1",[id]);
  expect(requestRow.state).toBe("payment");
  expect(requestRow.signature).toBeTruthy();
  await page.getByRole("button",{name:"Sign out",exact:true}).click();
  await expect(page).toHaveURL(base+"/");
  await operator.close(); await reviewer.close(); await president.close();
});
