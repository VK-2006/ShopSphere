# ShopSphere

Full-stack e-commerce learning project for Node.js, Express, local MongoDB/Mongoose and HTML/CSS/vanilla JavaScript (no React).

## Run on Windows

1. Install Node.js 20+ and MongoDB Community Server. Start your MongoDB server or service.
2. Open the project in VS Code and run `npm install`.
3. Copy the environment template: `Copy-Item .env.example .env` (PowerShell).
4. Generate a JWT secret: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`. Paste the result into JWT_SECRET in your local .env.
5. Optional: set ADMIN_EMAIL and ADMIN_PASSWORD (minimum 10 characters) in .env to create a demo admin. No password is committed.
6. Run `npm run seed` to insert sample products.
7. Run `npm run dev` or `npm start`. Open http://localhost:5000.

## Structure

- backend/models.js — users, products, sessions and orders
- backend/utils.js — authentication helpers, JWT signing and validation
- backend/auth.js — registration, login, refresh rotation, logout, preferences
- backend/shop.js — catalog, cart, wishlist, checkout and admin APIs
- backend/server.js — Express, middleware and MongoDB connection
- backend/seed.js — sample products and optional admin
- public/ — browser interface (HTML, CSS and vanilla JavaScript)

## API overview

| Method | Endpoint | Purpose |
|---|---|---|
| POST | /api/auth/register, /login | Create account, sign in |
| POST | /api/auth/refresh, /logout | Rotate refresh credential or revoke session |
| GET | /api/auth/me | User profile |
| PATCH | /api/auth/theme | Save theme |
| GET | /api/products | Search, filter, sort and paginate |
| GET | /api/products/:id | Product details |
| POST | /api/products | Add product (admin) |
| PUT, DELETE | /api/products/:id | Edit/archive product (admin) |
| GET | /api/cart | Cart |
| PUT | /api/cart/:id | Change quantity, zero removes |
| GET | /api/wishlist | Saved items |
| PUT, DELETE | /api/wishlist/:id | Save/remove item |
| GET, POST | /api/orders | Order history, cash-on-delivery checkout |
| GET | /api/admin/orders, /api/admin/stats | Admin overview |
| PATCH | /api/admin/orders/:id | Progress order status |

Auth uses a 15-minute JWT access token kept in frontend memory. A random seven-day refresh credential is stored in an HttpOnly, SameSite=Strict cookie. MongoDB stores only its SHA-256 hash; rotation atomically replaces the hash. Every protected request checks that its session still exists. Logout removes the session. Passwords use bcrypt.

## Development scope

This is a learning MVP, not production-ready. Payments are cash on delivery only; no payment gateway or real transaction is integrated. Standalone MongoDB checkout uses conditional stock decrements and best-effort compensation rather than a multi-document transaction, so it needs replica-set transactions, idempotency and concurrency hardening before real commerce. The UI only lists the first catalog page in admin; the public catalog supports pagination. Refresh-token reuse detection across token families, password reset, email verification, product photos, and production security review are future work. Do not deploy with real customer data without addressing these limitations.

## Verification

Run `npm test` for syntax checks and HTTP smoke tests; database integration requires a running local MongoDB server. Test register/login, refresh, cart, checkout and logout manually with the running app.

## Deploy to Vercel

ShopSphere can run as a single Express Vercel Function with files in `public/` served as static assets. The root `index.js` is the deployment entry point; local development continues to use `backend/server.js`.

1. Create a MongoDB Atlas cluster and a database user limited to the ShopSphere database. Configure network access for your chosen Vercel/Atlas connection method. Do not expose your local MongoDB to the Internet.
2. In Vercel, import the GitHub repository. Select the Express framework preset (or allow automatic detection), root directory `./`, and default settings. No custom build command or output directory is needed.
3. Set these **server-side** environment variables in Vercel's project settings for Production (and Preview only if using a separate preview database):
   - `MONGO_URI`: the Atlas driver connection URI with the ShopSphere database name.
   - `JWT_SECRET`: a unique random secret of at least 32 characters; use the generation command above.
   - `NODE_ENV`: `production` so refresh cookies use HTTPS.
4. Deploy. Check the deployment's `/healthz` endpoint for service health and `/api/health` for actual database connectivity.
5. To seed the remote database, temporarily set the Atlas URI and optional admin credentials in a private local `.env` file and run `npm run seed`. Restore your local development URI afterwards. Never commit the file or upload credentials to GitHub.

The cloud database is independent of your laptop's database. There is intentionally no automatic demo/admin seeding on deployment. Vercel's per-instance memory rate limiter is best-effort only; shared rate limits, transactional checkout, security review and production monitoring are necessary before accepting real orders or customer data.

## Storefront experience

The responsive storefront uses an editorial ivory/graphite/copper palette, light and dark themes, product quick-view dialogs, category chips and search, animated cart/wishlist indicators, accessible notifications, loading skeletons, and reduced-motion support. Sample product photography is AI-generated illustration rather than verified photographs of real merchandise. New catalog items without a corresponding sample image display a neutral placeholder. All customer operations still use the original Express/MongoDB API.

## Expanded catalog and email verification
- `npm run seed` creates 320 fictional catalog SKUs (16 product types × 4 editions × 5 variants) plus the original four products. Re-running the seed preserves existing stock and product edits. The 16 representative AI-generated product photographs are shared across variants, not exact color depictions.
- Six departments, stable pagination, page jump and search by product, category or variant.
- Email OTP: set **both** `RESEND_API_KEY` (sending-only key) and `OTP_FROM_EMAIL` (a verified sender, e.g. ShopSphere <verify@your-domain.example>) in Vercel environment variables or private local .env. In Resend, verify the domain and DNS before sending to customers. Redeploy after configuring. Never commit keys.
- When both variables are set, registrations and password logins issue a six-digit email challenge; no session is issued until successful verification. Codes are HMAC-digested and challenge-bound, expire in five minutes, have a 60-second resend cooldown and five verification attempts. Use Back to enter credentials again and request a replacement code.
- Unconfigured demo environments retain password-based authentication and show a clear status notice; no fake OTP or exposed code. Existing sessions are not revoked when activating OTP. Test real email delivery before accepting actual customers. Shared IP/email abuse monitoring and rate limiting are needed for production.
Set `OTP_REQUIRED=true` for policy enforcement even when delivery settings are missing; incomplete email configuration fails closed for new sign-ins instead of bypassing OTP.

### Authentication troubleshooting
OTP delivery is disabled until both `RESEND_API_KEY` and `OTP_FROM_EMAIL` are configured. For a Resend test sender (`onboarding@resend.dev`), delivery is restricted to the Resend account's own email address. A verified sending domain is necessary for arbitrary customer addresses. Configure production variables privately in Vercel and redeploy; never put the key in source code or chat. A resend button appears after the 60-second cooldown, rotates the challenge, and invalidates the old code. If the code expires, enter credentials again. Vercel uses only the immediate proxy for IP rate limiting, and guests no longer make unnecessary refresh requests.

### Catalog speed and variant art
- Product browsing begins independently of the account/session check. Public catalog requests omit credentials, use brief CDN caching (30-second freshness, 30-second background revalidation), bounded in-page caching and next-page JSON prefetch; admin fresh reads and all private account endpoints remain uncached. Checkout still validates current database prices and stock.
- Functions target Mumbai (`bom1`), near the existing Mumbai-region MongoDB Atlas cluster. Catalog reads use a narrow projection and lean objects. Cold cache and first-time connections may still take longer.
- All 320 seeded SKUs have unique AI-generated representative tiles, with four model editions and five colors per product type. Eight optimized WebP sheets pack 40 images each; only sheets near the viewport are loaded, and versioned filenames can be cached long-term. The original four products retain their distinct original images. Imagery is fictional, not verified real merchandise.

### Profile, About and Contact

- `/#profile`: authenticated account overview, editable name/phone/preferred address, saved theme, wishlist/bag/order shortcuts, password change and sign-out. Email is intentionally read-only. A successful password change verifies the old password and revokes existing refresh sessions. The preferred address pre-fills an empty checkout address; it does not modify historical orders.
- `/#about`: public project background and shopping features.
- `/#contact`: public contact form and FAQ. A submitted message is stored in MongoDB and a reference is returned; no email is sent. The admin dashboard contains a paginated support inbox with resolve/reopen actions.
- `PATCH /api/auth/profile`, `PATCH /api/auth/password`: authenticated account settings.
- `POST /api/contact`: validated public support request (basic per-instance rate limiting).
- `GET /api/admin/contact` and `PATCH /api/admin/contact/:id`: admin-only support management.

Existing users can use the new profile fields without a data migration. Support records are created on first submission. This remains a demo storefront, not a monitored customer service line.

### Performance and reliability pass

- Authentication configuration is independent of the database connection. Account refresh/login includes bag count and wishlist IDs, avoiding two follow-up requests; protected routes perform the session and user lookups concurrently.
- `POST /api/cart/:id/add` increments quantities atomically using a conditional MongoDB update and returns the latest bag count. Bag edits avoid replacing unrelated user data. Checkout uses a five-minute per-account lease to reject duplicate checkout and simultaneous cart edits.
- Catalog search is debounced, cached/prefetched results are reused, and requests time out with a visible message rather than hanging indefinitely. Mutations are not retried automatically after network errors.
- Product cards, quick view, navigation, FAQs, progress and button interactions use CSS transform/opacity transitions and respect reduced-motion settings.
- The checkout lease prevents simultaneous submissions, but does **not** turn the standalone-compatible compensation flow into a crash-atomic transaction. Production commerce would require transactions and durable idempotency.


### Gmail SMTP without a custom domain (demo)

ShopSphere now supports Gmail SMTP in addition to Resend. Use a dedicated Gmail
account for this demo; enable two-step verification and generate an application
password at https://myaccount.google.com/apppasswords. Do not use your normal
Google password or paste the app password into chat or source code.

Set these server-only variables in Vercel Project Settings → Environment Variables
for Production, then redeploy:

- `OTP_PROVIDER=gmail`
- `GMAIL_USER` — the dedicated sender's full Gmail address
- `GMAIL_APP_PASSWORD` — its 16-character app password (Secret)
- `OTP_REQUIRED=true` — explicitly keeps verification mandatory

Gmail is chosen when the Gmail variables are present, unless OTP_PROVIDER explicitly
chooses another provider. Missing or malformed credentials fail closed. A sender
account need not own a custom domain. SMTP sends are awaited over implicit TLS
(port 465) and credentials stay on the server. Gmail can rate-limit or block
automated sending and is intended here for small-scale demonstrations, not a
guaranteed production transactional email service. For real customer traffic,
prefer a verified transactional sender. Test actual delivery from Vercel before
using this app with real accounts.

## Administration and customer support

The administrator dashboard is available only to users with the server-side
`admin` role. Products can be created, edited, removed from the public catalog,
and restored; archival preserves order references. Customers can be suspended
with a reason: protected requests, password login, OTP verification and token
refresh check the account status, and suspension revokes refresh sessions and
outstanding login challenges. Admin accounts cannot be suspended from this UI.
The Reviews area supports pagination, reported-only filtering, hiding,
restoring, deleting, and moderation of written comments. Moderator edits retain
the original comment and publicly identify the edit and reason; star ratings
cannot be changed by administrators. The Customers area includes private
two-way support conversations, with the customer side accessible in My profile.

### Brevo OTP delivery

Create a Brevo account and verify a sender email in Brevo's Senders settings.
Transactional sending must be approved and available on that account.
In the deployment environment set:
```dotenv
OTP_PROVIDER=brevo
BREVO_API_KEY=<secret from Brevo>
BREVO_SENDER_EMAIL=<verified sender address>
OTP_REQUIRED=true
```
Do not put a real key into Git or client-side JavaScript. Redeploy after setting
the variables. `GET /api/auth/config` reports `otpDelivery: "brevo"` when the
configuration is present; this alone does not confirm inbox delivery. Test
registration using a real authorized recipient. Unconfigured or rejected
delivery fails closed. The code remains hashed, expires after five minutes,
and is consumed atomically.

### Brevo SMTP (recommended for Vercel Hobby)

Use a dedicated Brevo SMTP key rather than the HTTP API key. This uses TLS on
`smtp-relay.brevo.com:465`, and preserves the existing API IP restriction.
Brevo's SMTP IP restriction is separate; if enabled, dynamic Vercel egress
addresses will still need authorization. Keep the key in server-only production
environment variables, never in public JavaScript, Git, or logs.

```dotenv
OTP_PROVIDER=brevo-smtp
BREVO_SMTP_USER=<SMTP login shown by Brevo>
BREVO_SMTP_KEY=<dedicated SMTP key>
BREVO_SENDER_EMAIL=<existing verified sender>
OTP_REQUIRED=true
```

Redeploy after setting variables. `/api/auth/config` should then report
`otpDelivery: "brevo-smtp"` and `emailOtp: true`. Test a real verification
request; an accepted SMTP message does not guarantee inbox delivery. Existing
`BREVO_API_KEY` can be retained for rollback to `OTP_PROVIDER=brevo` without
changing account-wide API IP settings.

### Product reviews
Every product includes three deterministic, clearly labeled illustrative demo reviews with fictional member names and detailed product-family-specific feedback, including products added later. These examples are generated at read time and do not affect genuine customer scores, counts, votes, reports, or moderation. Any active signed-in user may post one review per product and edit or delete their own published review. Reviews made without a delivered demo order are labeled as unverified, and administrators retain moderation controls.
