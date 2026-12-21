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
