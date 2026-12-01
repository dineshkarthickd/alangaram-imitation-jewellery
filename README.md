# Alangaram Imitation Jewellery

A luxury e-commerce single-page application for Alangaram Imitation Jewellery, featuring artisanal jewellery collections, dynamic cart & wishlist cloud synchronization, secure UPI payments via Razorpay, automated order confirmation emails, and real-time Telegram alerts for store administration.

---

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4, Lucide React, Swiper, Canvas Confetti, Lenis smooth scroll, jsPDF & jspdf-autotable (invoice generation).
- **Database & Authentication:** Firebase Firestore & Firebase Google Authentication (direct browser access with security rules).
- **Backend / Serverless Functions:** Vercel Serverless Functions (`/api`), Node.js ES modules, `firebase-admin`, `nodemailer`, `crypto`.
- **Payment Gateway:** Razorpay (UPI zero-fee checkout flow with server-side price computation & cryptographic HMAC verification).
- **Media Storage:** Cloudinary (secure signed image uploads for admin inventory).
- **Notifications:** Customer order receipt via Gmail (Nodemailer) and store owner instant alerts via Telegram Bot API.

---

## Getting Started

### Development
Start the local Vite development server with the integrated `/api` serverless middleware:
```bash
npm run dev
```

### Build
Run TypeScript type-checking and build the production-ready distribution:
```bash
npm run build
```

### Lint
Run Oxlint on the project files:
```bash
npm run lint
```

---

## Required Environment Variables

Configure these environment variables in your local `.env` file (for local development) and in your **Vercel Project Settings** (for production):

### Client-Side Variables (`VITE_*`)
These variables are bundled with the frontend:
| Variable Name | Status | Description |
| :--- | :--- | :--- |
| `VITE_FIREBASE_API_KEY` | Optional / Default | Firebase Web API Key |
| `VITE_FIREBASE_AUTH_DOMAIN` | Optional / Default | Firebase Authentication Domain |
| `VITE_FIREBASE_PROJECT_ID` | Optional / Default | Firebase Project ID |
| `VITE_FIREBASE_STORAGE_BUCKET` | Optional / Default | Firebase Storage Bucket URL |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | Optional / Default | Firebase Cloud Messaging Sender ID |
| `VITE_FIREBASE_APP_ID` | Optional / Default | Firebase Application ID |
| `VITE_FIREBASE_MEASUREMENT_ID` | Optional / Default | Firebase Analytics Measurement ID |
| `VITE_RAZORPAY_KEY_ID` | **Required** | Razorpay Key ID used by the client-side checkout modal (hardcoded fallback has been removed for security) |

### Server-Side Variables (Confidential - Serverless Functions Only)
Never expose these variables to the client:
| Variable Name | Description |
| :--- | :--- |
| `FIREBASE_SERVICE_ACCOUNT_KEY` | Service account JSON string with administrative privileges for Firebase Admin SDK |
| `RAZORPAY_KEY_ID` | Razorpay Key ID for backend API calls |
| `RAZORPAY_KEY_SECRET` | Razorpay Key Secret for order creation & HMAC-SHA256 signature verification |
| `RAZORPAY_WEBHOOK_SECRET` | **Required** Razorpay Webhook secret for HMAC-SHA256 signature validation in `/api/razorpay-webhook` |
| `EMAIL_USER` | Gmail address used by Nodemailer to dispatch customer receipts |
| `EMAIL_PASS` | Gmail App Password for Nodemailer authentication |
| `TELEGRAM_BOT_TOKEN` | Telegram Bot Token from @BotFather (fallback if not configured in Firestore `settings/telegram`) |
| `TELEGRAM_CHAT_ID` | Telegram Chat ID for alerts (fallback if not configured in Firestore `settings/telegram`) |
| `CLOUDINARY_CLOUD_NAME` | Cloudinary Cloud Name for signed image uploads |
| `CLOUDINARY_API_KEY` | Cloudinary API Key for signed image uploads |
| `CLOUDINARY_API_SECRET` | Cloudinary API Secret used in `/api/cloudinary-sign` to generate SHA-1 upload signatures |

---

## Razorpay Webhook Configuration (Store Owner Setup)

To ensure orders are confirmed reliably even if the customer's phone sleeps, network disconnects, or browser closes immediately after UPI payment:

1. Log in to the **[Razorpay Dashboard](https://dashboard.razorpay.com/)**.
2. Navigate to **Account & Settings** > **Webhooks** (under Website & App Settings).
3. Click **Add New Webhook**.
4. Configure the webhook:
   - **Webhook URL:** `https://alangaramimitationjewellery.vercel.app/api/razorpay-webhook`
   - **Secret:** Generate or enter a secure random secret string.
   - **Active Events:**
     - `payment.captured`
     - `order.paid`
     - `payment.failed`
5. Click **Create Webhook**.
6. Open your **Vercel Project Dashboard** > **Settings** > **Environment Variables**:
   - Add variable `RAZORPAY_WEBHOOK_SECRET` with the exact secret from step 4.
7. Return to Razorpay Dashboard > **Settings** > **Payment Capture Settings**:
   - Set capture setting to **"Authorisation post 12 mins"** (or auto-capture) to ensure payments are captured automatically.

---

## Order Status Lifecycle

Orders progress through the following states:

```
[Customer creates order]
         │
         ▼
  Pending Payment ──────(Payment Fails / Times out)─────► Payment Failed / Payment Timeout
         │
         │ (Customer pays via UPI)
         ▼
  /api/verify-payment (HMAC verification + stock decrement)
         │
         ▼
  Order Confirmed ────► Gmail receipt & Telegram alert sent
         │
         ▼ (Admin ships order with tracking ID)
     Shipping
         │
         ▼
 Ready to Deliver
         │
         ▼
Delivered Successfully
```

1. **`Pending Payment`**: Order record is initialized in Firestore by the authenticated user with status `'Pending Payment'`. The client calls `/api/razorpay`, where the server verifies current product pricing and stock, creates or reuses the Razorpay order session, and updates the Firestore document with `razorpayOrderId`, `razorpayOrderIds`, `totalAmount`, `shippingCost`, and `amountVerifiedAt`.
2. **`Payment Cancelled` / `Payment Failed`**: When checkout is dismissed or payment fails, events are reported to `/api/order-event`. Direct Firestore write access for users is disallowed in `firestore.rules` (create + read only). Store admins receive real-time Telegram alerts with customer contact info for fast recovery. Orders with `Pending Payment`, `Payment Failed`, `Payment Cancelled`, or `Payment Timeout` can be safely retried.
3. **`Order Confirmed`**: Status is updated **strictly on the backend** through the shared `confirmOrder` transaction called by either `/api/verify-payment` or `/api/razorpay-webhook`:
   - Validates payment signature / authenticity.
   - Verifies the captured amount equals the order `totalAmount`.
   - Decrements product inventory atomically (marking `stockIssue: true` if an item is out of stock).
   - Writes `confirmedBy` (`'client-verify'` or `'webhook'`).
   - Dispatches customer email receipts and store owner Telegram alerts via `Promise.allSettled`.
   - Replay-safe and idempotent: duplicate notifications or double-decrementing stock are prevented even if client verify and webhook arrive concurrently.
4. **`Shipping`**: Admin updates status from the admin panel upon dispatch and provides courier tracking details.
5. **`Ready to Deliver`**: Order is out for delivery.
6. **`Delivered Successfully`**: Final fulfilled state.
7. **`Cancelled`**: Order cancelled by store administrator (requires confirmation dialog; logs reason and timestamp in `statusHistory`).

---

## Deploying Firestore Security Rules

To deploy updated rules to Firebase Firestore:

1. Open the **[Firebase Console](https://console.firebase.google.com/)**.
2. Navigate to **Firestore Database** > **Rules**.
3. Copy the entire contents of [`firestore.rules`](./firestore.rules) and paste them into the online editor.
4. Click **Publish** to apply the rules immediately across production.

> **Admin access note:** Admin emails stored in Firestore `settings/admins.emails` must be lowercase so `firestore.rules` (`isAdmin()`) matches `request.auth.token.email.lower()`.

Alternatively, using the Firebase CLI (after logging in):
```bash
firebase deploy --only firestore:rules
```
*(Do not run automated deploy commands in CI/CD without proper credentials.)*
