# BNPay সেটআপ গাইড (বাংলা)

এই গাইড অনুসরণ করে যে কেউ **Cloudflare ফ্রি প্ল্যানে** নিজের আলাদা **বিকাশ ও নগদ পেমেন্ট গেটওয়ে (BNPay)** চালু করতে পারবেন।

---

## ১. GitHub রিপো Fork ও Cloudflare ডিপ্লয়
1. এই GitHub রিপোটি **Fork** করুন।
2. README-এর **Deploy to Cloudflare** বোতামে ক্লিক করুন (অথবা CLI দিয়ে):
   ```bash
   cd worker
   npm install
   npx wrangler d1 create bnpay-db
   # প্রাপ্ত database_id টি worker/wrangler.toml ফাইলে বসান
   npx wrangler d1 migrations apply bnpay-db --remote
   cd ../web && npm install && npm run build
   cd ../worker && npm run deploy
   ```
3. **গোপন Secret সেট করুন** (কখনো রিপোতে কমিট করবেন না):
   ```bash
   cd worker
   npx wrangler secret put ADMIN_PASSWORD
   npx wrangler secret put SESSION_SECRET
   ```

---

## ২. ওয়েব অ্যাডমিন প্যানেল বা অ্যাপের ভেতরেই লগইন
- ডিপ্লয় হওয়ার পর আপনার সার্ভার URL হবে: `https://bnpay-gateway.<subdomain>.workers.dev`
- **BNPay Android অ্যাপের** `অ্যাডমিন` ট্যাবে গিয়ে অথবা ব্রাউজারে ওই URL খুলে `ADMIN_PASSWORD` দিয়ে লগইন করুন।
- **সেটিংস** থেকে ব্যবসার নাম, লোগো URL, **বিকাশ নম্বর**, ও **নগদ নম্বর** সংরক্ষণ করুন।
- প্রতিটি ওয়েবসাইট/অ্যাপের জন্য আলাদা **প্রজেক্ট** তৈরি করে নিজস্ব **নাম, লোগো, API Key ও Webhook URL** সেট করুন।

---

## ৩. Android অ্যাপ ইনস্টল ও অনুমতি (গুরুত্বপূর্ণ)
- মূল রিপোর **GitHub Releases** থেকে `BNPay` APK নামিয়ে ইনস্টল করুন (প্যাকেজ: `com.bnpay.gateway`)।
- **Restricted Settings চালু করা (Android 13/14/15+):**
  1. `Settings` → `Apps` → `BNPay` খুলুন।
  2. উপরে ডানদিকের ৩-ডট (⋮) মেনুতে ট্যাপ করুন।
  3. **Allow restricted settings** চালু করুন।
- **BNPay অ্যাপের `সেটআপ` ট্যাব** খুলে:
  - `SMS গ্রহণের অনুমতি` দিন (শুধু `bKash` ও `NAGAD` SMS ধরা হবে)।
  - `Battery Optimization` **Unrestricted** করুন, যাতে ব্যাকগ্রাউন্ডে SMS ফরওয়ার্ড বন্ধ না হয়।
  - Xiaomi/Oppo/Vivo/Realme ফোনে `Autostart` চালু রাখুন।

---

## ৪. ডিভাইস যুক্ত করা (QR স্ক্যান)
1. অ্যাডমিন প্যানেল (অ্যাপ বা ওয়েব) → **ডিভাইস** → ফোনের নাম দিয়ে **QR কোড তৈরি করুন**।
2. ফরোয়ার্ডার ফোনে **ফরোয়ার্ডার** ট্যাব → **QR স্ক্যান** করে যুক্ত করুন।
3. `সংযোগ পরীক্ষা` বাটনে চাপ দিয়ে অনলাইন নিশ্চিত করুন।
4. একই ফোনে **bKash ও NAGAD** দুটোই (একই SIM বা SIM 1 / SIM 2) একসাথে কাজ করবে।

---

## ৫. আসল SMS ফরম্যাট যাচাই (অত্যন্ত জরুরি)
ডিফল্ট `sms_parser_rules` খসড়া হিসেবে দেওয়া আছে। ডিপ্লয়ের পর আপনার আসল **বিকাশ ও নগদের টাকা পাওয়ার SMS** (ব্যক্তিগত নম্বর ঢেকে) দিয়ে `worker/migrations/` অথবা D1 টেবিলের `body_regex` মিলিয়ে নিন—এতে APK বদলাতে হবে না।

---

## ৬. নিরাপত্তা নীতি
- শুধু **HTTPS** সংযোগ গ্রহণযোগ্য।
- কখনোই বিকাশ বা নগদের অফিসিয়াল পেজ নকল করা হয় না এবং **পিন বা OTP কখনোই চাওয়া হয় না**।
- ডিভাইস কী **Android Keystore (AES-256-GCM)** দিয়ে এনক্রিপ্ট করে রাখা হয়।
- প্রতিটি SMS ও Ping **HMAC-SHA256 + timestamp (±5 মিনিট)** দিয়ে স্বাক্ষরিত।
