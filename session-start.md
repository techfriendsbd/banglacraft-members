# Banglacraft Member Portal Session Handoff

## Resume here

Banglacraft is the Bangladesh Handicrafts Manufacturers and Exporters Association. The client requested full member-portal launch on **December 1, 2026**. Resume with the launch inputs below.

### Verified production status

Checked on **November 30, 2026** in Asia/Dhaka. The public site and Back Office are live, and the payment IPN route is reachable over HTTPS. The Cash Incentive release is deployed with member access closed. [Production release](https://github.com/techfriendsbd/banglacraft-members/actions/runs/46414720597)

- All **674 authorized member records** (IDs 0001–0674) are in the private production database. All 674 are unverified and zero member accounts are enabled.
- Two Back Office accounts are enabled, one Vendor and one Super Admin. The rest of the approved staff roster and its office designations are pending.
- Member sign-in and applications remain closed in production. The live SSLCommerz credentials are stored in the VPS's private configuration. The Secretary's and President's signing files are configured in the private directory. The production mail sender and official seal are pending. Runtime settings and the roster import procedure are in [README.md](README.md).
- The app includes the member workspace, staff queues and reports, membership applications and renewals, the four certificate request workflows, cash approvals, PDF issuance, and public certificate verification. Playwright and synthetic workflow checks covered membership approval, renewals, certificate downloads, fee editing, and the President's restricted Cash Incentive view. An upload of a 170-page PDF also passed.

The Cash Incentive cart agreed on **November 30, 2026** supports one checkout for approved charges at `/portal/cart`. The `PORTAL_CASH_INCENTIVE` switch enables that workflow and the supporting profile updates independently. Live session requests for **৳450** and **৳1,170** from the production VPS were rejected with “Transaction amount is not allowed as per admin configuration.” The production sender, the official seal, and approved member and staff activation records are also pending. See [Cash Incentive Certificate](#cash-incentive-certificate) for the workflow.

The isolated manual test portal runs on port **3215**. Its sample accounts cover current and overdue members and all Back Office roles. The test portal shows applicant verification and recovery codes on-screen and offers popup payment confirmation. See [manual test setup](README.md#manual-test-portal) for account credentials and configuration.

## Environment and deployment

- Repo is `techfriendsbd/banglacraft-members` on GitHub. Work in the existing checkout and inspect `git status` before editing.
- Stack is Next.js and TypeScript, Drizzle, PostgreSQL, Docker Compose, and GitHub Actions. Validate forms on the server. Use Playwright for module workflows and run checks before deploying.
- Start local development with `docker compose up --detach --build --wait`. Local app is at `http://127.0.0.1:3000`. The workspace `.env` has local settings.
- Pushes to `main` build and smoke-test a Linux amd64 image in GitHub Actions, publish it to GHCR, and deploy by digest to the VPS. The VPS pulls and runs the image. Compilation runs in CI.
- Production domain is `members.banglacraft.org`. The Ubuntu 24.04 LTS VPS is `84.247.138.17`. Verified key-based SSH access is documented in local, git-ignored `credentials.md`. Deployment files and the private env are under `/opt/banglacraft-members`.
- DNS is served by XeonBD. The authoritative record points to the new VPS, Caddy is enabled, and the domain was verified with a trusted Let's Encrypt certificate, HTTP-to-HTTPS redirect, and healthy app. If a workstation still sees the Arale login, check its DNS against public resolvers. The older address was `194.163.171.246`. Protect the other application's production deployment on that VPS.
- The repo is public. Keep passwords, API keys, SSH private keys, the member register, signed examples, and official signature and seal artwork in private storage.

## Interface

The responsive public site links to **View Services**, **Become a Member**, **Sign In**, and **Verify certificate**. It uses Banglacraft handicraft photography, compact Roboto headings, custom CSS, and UI/UX Pro Max guidance. English is the default. The English/Bangla switch covers public content and workspace navigation, with some workflow copy still in English. Light and dark modes are available. Forms support Bangla text, and numeric fields and telephone numbers accept ASCII `0–9`.

## Identity and access

- Accounts are portal-managed. A company or organization is the member and is represented by a person. Store the company, membership, and representative login separately so changes preserve membership history.
- Members sign in at `/portal/sign-in` with their four-digit serial, including leading zeros, and password. Initial member credentials require a first-sign-in password change. Password recovery sends a code to the member's verified email. Applicants use their email address, password, and an emailed verification code to sign in.
- Staff and vendors sign in at [the Back Office](https://members.banglacraft.org/backoffice) with their work email or an assigned username of 8–64 characters. Staff and vendor passwords require at least eight characters. First sign-in requires a password change. The **New password** field has a show/hide eye button, and Back Office sign-out returns to `/backoffice`.
- The authorized register is **all 674 rows, IDs 0001–0674**. The filename ends at 0648 and the user explicitly confirmed the full table. The correct source is `Member List With (ID-0001-0648).docx`. `Banglacraft_Website_Quotation.docx` is the price quotation.
- The register was converted and checked with `scripts/prepare-member-register.py`. The private staging CSV is at `~/Documents/BanglaCraft/production-import/member-register.csv`. It preserves the source fields and flags absent, ambiguous, or shared email addresses. Forty-five rows use `noemail@banglacraft.org` as a contact placeholder. Member password recovery uses a verified address.
- Development uses the fictional CSVs under `fixtures/development/`. Staff fixtures include an Operator, Secretary, President, Vendor, and Super Admin. The Secretary and President fixtures each have Operator, Reviewer, and Approver roles to exercise overlapping permissions.
- Workflow roles are **Vendor, Admin, Operator, Reviewer, and Approver**. Vendor and Admin have the same permissions. Staff may hold multiple workflow roles. Secretary and President are offices and signing designations independent of role assignment.
- **Super Admin** is a standalone role for staff and vendor account management, including role assignments and sign-in access. It opens **Staff accounts** at `/portal/staff`. The account cannot hold any workflow role or signing office, and server checks block access to the work queue, member records, and uploaded documents.
- Staff pick work from a shared queue for any role they hold. Track who acted, in which role, when, and what changed. Staff can act at multiple workflow stages subject to account-specific confidentiality rules.
- Authorized staff can update member data. The Secretary approves registered-email or representative changes. Staff-assisted recovery for members who lose inbox access was proposed and needs confirmation.
- Each member profile has an **Authorized Signature** image linked to the company and its signing representative. Members can upload it through **Update Profile**, and authorized back-office staff can upload it on the member's behalf. Store the asset privately and record uploads and replacements in the audit history.

## Membership and dues

### Become a Member

Ordinary and Associate companies can apply online. Collect company, business, and representative details, then accept multiple files and multipage documents under each applicable checklist item:

1. Application form.
2. Representative's national ID or voter ID.
3. Representative's passport-size photo. The paper checklist calls for two copies.
4. Trade licence showing handicrafts, cottage industry, or weaving.
5. TIN certificate.
6. Limited-company document called Article of Memorandum in the checklist.
7. Company bank statements covering one year.

The digital equivalents of the paper application and two printed photo copies still need confirmation. The public form at `/portal/application` accepts applications and supports reopening drafts, submissions, and corrections in the same browser. At final approval, staff confirm the public applicant's email address for credential delivery. Email delivery requires the configured production sender.

- Online application fee is Tk 0. Lifetime admission is Tk 15,000 and first-year dues are Tk 5,000. Total joining payment is **Tk 20,000** for either category.
- After the applicant submits the form and uploads, show **Awaiting Payment**. Verified full payment triggers the **New Member Application** notification to all five back-office roles and puts the application into **Operator → Reviewer → Approver**.
- On membership approval, assign the next available four-digit ID, activate the account, email the initial credentials, and issue the downloadable Membership Certificate.
- If a paid application is declined, the back office returns the full payment. Keep the application in **Declined** status and retain its history.

### Renewal, cash, and membership certificate

- Dues are **Tk 5,000 each July 1–June 30 membership year**. Apply the full amount even if the member applies near the end of the year. A June application pays for the period ending June 30. The following fiscal year has its own dues.
- Accept SSLCommerz and staff-recorded office cash for applications and renewals. Cash follows **Operator records → Reviewer checks → Approver confirms**. Track the receipt reference, amount, date, actors, and membership year or application. Final approval credits the payment and triggers the same paid workflow.
- Verified renewal payment automatically issues a new downloadable Membership Certificate for the paid year. Retain earlier issued PDFs. The landscape design includes company details, representative, membership category, BM-ID, issue date, June 30 expiry, both signatures, and the issuing-office seal.
- Every membership certificate has a QR code for public verification of the company name, BM-ID, and validity of that specific certificate.
- Back-office Operators enter historical certificates and receipts through a dedicated UI. Historical entry accepts any record date.

## Member Dashboard and service workflow

Member actions are Letter of Certification, Certificate of Origin, No Objection Certificate, Cash Incentive Certificate, Update Profile, service-status notifications, membership certificate downloads, and General Enquiry. Show a dated request timeline and the agreed labels **Draft, Submitted, Under Review, Needs Corrections, Awaiting Payment, Issued, Declined**.

Certificate requests use **Operator → Reviewer → Approver**. Staff can correct drafts at applicable stages and the audit history records edits and decisions. Approved certificates use the configured signing profiles and seal. Send the member a link to their downloadable document when the service's release conditions are satisfied.

### Letter of Certification

Free for active members current on dues. Require the member's reason in their own words. Capture purpose, recipient if addressed, and structured fields. Event requests include representative name and title, relevant passport details, and event and destination. Financing requests include business and export activity, intended use, and any cited circular details. Prefill company details and verify membership standing. Allow Bangla explanations and issue the letter in English.

The Operator enters the reference number. Operators can enter the draft directly or use the optional Ollama drafting integration when configured. Qwen is the preferred model. The portal supplies verified factual fields and official assets. Both the draft and the staff corrections are tracked. Confirm which stored signatory or signatures the final letter uses.

### Certificate of Origin

Use the one-page A4 English GSP Form A layout. One certificate covers one invoice and one goods entry. The member supplies the Export Promotion Bureau reference number. Keep the nine sections in the form and output:

1. Exporter and EPB registration.
2. Consignee.
3. Transport and route, including applicable bill of lading, vessel, and container fields.
4. Item number or reference to the commercial invoice.
5. Packages and goods description, including relevant PO, S/C, EXP, BIN, and shipping bill fields.
6. Origin criterion and HS code.
7. Weight and quantity.
8. Invoice number and date.
9. Certification and signature and seal.

The Operator can correct submitted data before review and approval. Use the established signature and seal mechanism. Confirm the service fee and exact signatory choice before going live. A locally verified one-page PDF proof is under `output/pdf/` in the owner's checkout.

### No Objection Certificate

One launch type for free-of-cost, returnable raw material imports under bond for processing and return to the beneficiary. Free for active members current on dues. Use a fixed editable template and put verified form values directly into it. The Secretary's signature and seal are sufficient.

Capture applicant and bond licence, beneficiary and processing contract, invoice and packing list, house and master air waybills, net weight and boxes, and repeatable goods lines. Include HS code, quantity, unit value, invoice total, currency, and the declarations for returnable goods, absence of a letter of credit, and no payment for materials. Record processing and transport charges as applicable. Require the signed request letter, commercial invoice, packing list, and air waybill uploads. Keep the invoice value and flag rounding discrepancies for review.

### Cash Incentive Certificate

Members can submit multiple Cash Incentive applications and keep them in a cart for one checkout. Each submission has its own form, category-wise attachments, and service charge recorded against its cart entry. The government assesses incentives per application, so apply the fee schedule to each application's verified net FOB.

Use the Bangla template. Collect exporter and buyer and buyer's bank details, contract or LC, invoice and shipment, exported goods, local inputs and suppliers, EXP, realized proceeds and realization date, PRC number and issue date, and **net FOB in field 12**.

1. The member fills in and submits the online form with supporting documents. The portal generates the Bangla top sheet from the application and places the member company's stored **Authorized Signature** at both exporter signature-and-date blocks shown in the sample: one immediately below field 12 and above the exporter's declaration, and one below that declaration and above Banglacraft's certification text. Use the same signature asset in both positions and record its version with the submitted application so later profile updates do not change the signature used for that request. The portal-generated top sheet is available to authorized staff during review.
2. Keep attachments under their document categories within each application. Accept multiple files per category, including PDFs of 170 pages or more. Categories are forwarding letter, TT/PO/LC papers, invoice, EXP form, packing list, bill of lading, shipping bill, and PRC.
3. Each submitted application enters its own **Operator → Reviewer → Approver** workflow and sends a generic incoming-request notification to all back-office users. The Operator reviews that application's documents and uses its verified net FOB and the fee schedule to determine the proposed service charge.
4. The Reviewer or Secretary sees the full form, documents, and fee, then forwards the review.
5. The Approver or President sees only the approval summary, including request reference, verified net FOB, charge, and review outcome. Protect attachments and applicant client identities and addresses on the server across APIs, previews, downloads, reports, and other role permissions. This restriction follows the President's account even with Operator, Reviewer, Admin, or Vendor access.
6. Approve, decline, or request corrections for each application individually. Approval makes that application's approved charge payable in the cart and sends the member an email or WhatsApp payment request.
7. Cart checkout makes one payment for the sum of the individual approved charges included in that checkout. Record which applications the payment covers and how much was paid for each. Once the full payment is verified, release each covered application's approved certificate separately. Each certificate carries the member's authorized signature in both exporter blocks and the Secretary's and President's stored signatures and applicable seal in the Banglacraft certification area.

The current **39-band** service-charge schedule took effect on February 15, 2023. Apply one flat BDT charge using the inclusive USD ceiling covering net FOB. The first band is Tk 450 through USD 1,000. The sample net FOB of USD 263.49 costs Tk 450. The last published band is Tk 46,800 through USD 355,000. Production is seeded with the **27 verified bands** covering net FOB through USD 235,000. The remaining 12 bands still need the complete source. Amounts above the verified ceiling require Secretariat review.

The [fee schedule](https://members.banglacraft.org/portal/fees) uses effective-dated drafts. Enter the **FOB ceiling (USD)** and **Flat service charge (BDT)** in separate columns. The row **+** inserts below that band and **−** removes it. **Add band** appends a row. Saving skips fully blank rows and identifies partially filled rows. A Secretary who also holds the Approver role can publish a fee version. Each application stores the verified FOB, fee version, matched band, and approved charge. Confirm foreign-currency conversion, the policy above the final verified band, coverage of multiple invoices or shipments, and the final local-input declaration wording.

### General Enquiry

Show the published office address, Fare Diya Complex (3rd Floor), 11/8/E, Free School Street, Panthapath, Dhaka-1205. Collect name, reply email, subject, and message. Prefill signed-in member details. Send to a configured organization inbox with the sender's email as Reply-To. Operator and Secretary notifications can be configured. Confirm the recipient inbox and whether public visitors can submit.

## Back-office dashboard

Put the role's shared work queue first. Operators see paid membership applications, new requests, corrections, and cash entries to prepare. Reviewers see pending reviews, supporting evidence, charges, and cash entries to verify. Approvers see applications and receipts awaiting decisions, with the restricted Cash Incentive view.

Default summaries to the July–June membership year with calendar-year and custom filters. Show active, inactive, and unverified member counts, paid and unpaid dues, outstanding balances, and requests received, served, open, and awaiting payment by service. Count a certificate as served when it becomes downloadable. Report gross receipts, refunds, and net collections in taka by fee type and payment channel using verified SSLCommerz payments and approved cash entries.

## SSLCommerz integration

SSLCommerz supplied the live Store ID and Store Password for the BANGLACRAFT merchant. The live registration currently lists `banglacraft.org`. The portal will take payment from `members.banglacraft.org`. Confirm with SSLCommerz that the live registration covers the portal subdomain. Configure both credential values through the private VPS environment.

| API | Testbox | Live |
|---|---|---|
| Transaction session, HTTP POST | `https://sandbox.sslcommerz.com/gwprocess/v4/api.php` | `https://securepay.sslcommerz.com/gwprocess/v4/api.php` |
| REST validation | `https://sandbox.sslcommerz.com/validator/api/validationserverAPI.php` | `https://securepay.sslcommerz.com/validator/api/validationserverAPI.php` |

Use separate testbox and live credentials. The public `testbox` credential pair in SSLCommerz's API examples was verified by creating a sandbox session with synthetic customer data and HTTPS return URLs on `members.banglacraft.org`. The API returned `SUCCESS` and a sandbox `GatewayPageURL`. This verifies session creation. The deployed app has checkout, IPN, and browser-return handlers. A completed testbox payment with matching IPN and server validation still needs verification. If that test requires a dedicated testbox store or a registered testbox URL change, coordinate it with SSLCommerz. [SSLCommerz API guide](https://developer.sslcommerz.com/doc/v4/)

1. **Create a transaction session.** POST from the server using the selected store credentials, a unique transaction ID, the expected BDT amount, and the success, failure, cancellation, and IPN URLs. Persist the payment attempt and session key and redirect the member to `GatewayPageURL`.
2. **Receive and validate the IPN.** Create an HTTPS POST endpoint and register it under **My Store → IPN Settings** for the relevant environment. Use the notification's `val_id` with the SSLCommerz REST Validation API to verify the transaction ID, amount, currency, and payment status. Accept successful validated transactions once, even if IPNs or callbacks are repeated. Hold transactions with `risk_level = 1` for customer verification before crediting payment or releasing a certificate.
3. **Handle the browser return.** Provide success, failure, and cancellation return pages that show the server's recorded payment status. Credit payments and trigger membership or certificate workflows from verified server-side results.

For Cash Incentive cart checkout, create one transaction for the total of the approved application charges in that checkout. Link the transaction to each covered application and its charge. On verified full payment, credit each application once, including when SSLCommerz repeats a notification.

See [SSLCommerz's IPN and callback overview](https://developer.sslcommerz.com/) for the provider's flow.

## Production inputs still open

- Provision the rest of the approved staff roster with work emails, role assignments, and office designations. Confirm member categories, status, verified email addresses, and paid-through dates before member activation.
- Complete the SSLCommerz testbox payment, IPN, and validation checks. Confirm the live registration covers the portal subdomain before enabling live collections.
- Approved mail service and production sender. Use the already selected development sender through local config. Confirm WhatsApp launch scope.
- Official issuing-office seal forthcoming. The Secretary's and President's signature JPEGs are configured in private production storage. The repo has a development-only synthetic seal.
- Obtain the remaining 12 Cash Incentive tariff bands and confirm the final certificate templates, Certificate of Origin fee, and signing choices. Resolve the business-rule gaps noted under each module. Use synthetic records and test payments during development.

## Reference materials

- Public organization references are [Banglacraft](https://banglacraft.org/), [Become a Member](https://banglacraft.org/become-a-member/), [Member Benefits](https://banglacraft.org/members-benefit/), [Cash Incentive Certificate](https://banglacraft.org/incentive-certificate/), and the [SSLCommerz integration guide](https://developer.sslcommerz.com/doc/v4/).
- Private originals and reference photos are kept under `~/Documents/BanglaCraft/`. The filled Cash Incentive sample is the WhatsApp photo dated November 27, 2026 at 10:58:12 PM. The folder also contains `ServiceChargeOfLC.jpg`, `Form.jpeg`, and `Certificate.jpg`. Use the originals privately to verify the complete tariff, layout, and wording.
