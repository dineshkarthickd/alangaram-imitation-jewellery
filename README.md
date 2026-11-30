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
| `EMAIL_USER` | Gmail address used by Nodemailer to dispatch customer receipts |
| `EMAIL_PASS` | Gmail App Password for Nodemailer authentication |
| `TELEGRAM_BOT_TOKEN` | Telegram Bot Token from @BotFather (fallback if not configured in Firestore `settings/telegram`) |
| `TELEGRAM_CHAT_ID` | Telegram Chat ID for alerts (fallback if not configured in Firestore `settings/telegram`) |
| `CLOUDINARY_CLOUD_NAME` | Cloudinary Cloud Name for signed image uploads |
| `CLOUDINARY_API_KEY` | Cloudinary API Key for signed image uploads |
| `CLOUDINARY_API_SECRET` | Cloudinary API Secret used in `/api/cloudinary-sign` to generate SHA-1 upload signatures |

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

1. **`Pending Payment`**: Order record is initialized in Firestore by the authenticated user with status `'Pending Payment'`. The client calls `/api/razorpay`, where the server verifies stock, computes line item prices and shipping costs, creates the Razorpay order session, and updates the Firestore document with `razorpayOrderId`, `totalAmount`, `shippingCost`, and `amountVerifiedAt`.
2. **`Payment Failed` / `Payment Timeout`**: If payment fails or times out in the browser, the client updates the order status to `'Payment Failed'` or `'Payment Timeout'` (permitted by security rules).
3. **`Order Confirmed`**: Status is updated **strictly on the backend** inside `/api/verify-payment` after validating the Razorpay payment signature and checking captured payment amounts. Within an atomic transaction, product stock is decremented (flagging `stockIssue: true` if stock is insufficient). Upon transaction commitment, customer email receipts and admin Telegram alerts are dispatched.
4. **`Shipping`**: Admin updates status from the admin panel upon dispatch and provides courier tracking details.
5. **`Ready to Deliver`**: Order is out for delivery.
6. **`Delivered Successfully`**: Final fulfilled state.
7. **`Cancelled`**: Order cancelled by store administrator.

---

## Deploying Firestore Security Rules

To deploy updated rules to Firebase Firestore:

1. Open the **[Firebase Console](https://console.firebase.google.com/)**.
2. Navigate to **Firestore Database** > **Rules**.
3. Copy the entire contents of [`firestore.rules`](./firestore.rules) and paste them into the online editor.
4. Click **Publish** to apply the rules immediately across production.

Alternatively, using the Firebase CLI (after logging in):
```bash
firebase deploy --only firestore:rules
```
*(Do not run automated deploy commands in CI/CD without proper credentials.)*
