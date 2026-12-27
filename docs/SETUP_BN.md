# BNPay অটোমেটিক সেটআপ গাইড (GitHub Actions + Secrets)

কোনো ম্যানুয়াল CLI বা কমান্ড চালাতে হবে না। শুধু **GitHub Secrets** বসিয়ে দিলেই **GitHub Actions** নিজে থেকেই:
- ওয়েব পেমেন্ট পেজ ও অ্যাডমিন প্যানেল বিল্ড করবে
- Cloudflare-এ **D1 ডাটাবেস (`bnpay-db`)** অটো তৈরি ও migration চালাবে
- Worker ডিপ্লয় করবে ও গোপন secret সেট করবে
- **BNPay Android APK (`com.bnpay.gateway`)** টেস্ট করে সাইনড রিলিজ তৈরি করবে

---

## ১. GitHub Secrets যোগ করুন
GitHub রিপোর `Settings → Secrets and variables → Actions → New repository secret`-এ গিয়ে নিচের ৭টি Secret দিন:

### Cloudflare ডিপ্লয়ের জন্য (৪টি)
| Secret নাম | কোথায় পাবেন / কী দেবেন |
|---|---|
| `CLOUDFLARE_API_TOKEN` | Cloudflare Dashboard → My Profile → API Tokens → Create Token (**Workers Scripts Edit** + **D1 Edit** + **Account Settings Read**) |
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare Dashboard → ডানপাশে **Account ID** |
| `ADMIN_PASSWORD` | অ্যাডমিন প্যানেলে লগইন করার জন্য আপনার পছন্দের শক্ত পাসওয়ার্ড |
| `SESSION_SECRET` | লম্বা র‍্যান্ডম স্ট্রিং (কমপক্ষে ৩২ অক্ষর) |

### সাইনড Android APK-এর জন্য (ঐচ্ছিক — না দিলেও অটোমেটিক ইনস্টলযোগ্য APK তৈরি হবে)
| Secret নাম | কী দেবেন |
|---|---|
| `KEYSTORE_BASE64` | আপনার `.jks` keystore ফাইলের base64 টেক্সট (key alias অবশ্যই `upload` হতে হবে) |
| `STORE_PASSWORD` | keystore-এর পাসওয়ার্ড |
| `KEY_PASSWORD` | key-এর পাসওয়ার্ড |

*(এই ৩টি না দিলেও GitHub Actions অটোমেটিক ইনস্টলযোগ্য `bnpay-apk` তৈরি করে দেবে। পরে আপডেট ওভাররাইট করার জন্য এই ৩টি Secret যোগ করলে সাইনড Release APK তৈরি হবে।)*

*(ঐচ্ছিক: আলাদা D1 নাম চাইলে `Settings → Secrets and variables → Actions → Variables`-এ `D1_DATABASE_NAME` দিতে পারেন; না দিলে ডিফল্ট `bnpay-db` ব্যবহার হবে।)*

---

## ২. অটোমেটিক রান করুন
1. `main` ব্রাঞ্চে push করলেই (অথবা GitHub-এর **Actions** ট্যাবে গিয়ে):
   - **`Deploy BNPay to Cloudflare`** রান করে **Job Summary** থেকে আপনার লাইভ `https://bnpay-gateway.<subdomain>.workers.dev` URL নিন।
   - **`Build & Release BNPay APK`** রান করে **Artifacts** থেকে (অথবা `v1.0.0` ট্যাগ পুশ করলে **Releases** থেকে) `BNPay` APK ডাউনলোড করুন।

---

## ৩. ফোনে ইনস্টল ও যুক্ত করা
1. বিকাশ ও নগদ সিম থাকা ফোনে APK ইনস্টল করুন।
2. **Android 13/14/15+:** `Settings → Apps → BNPay → ⋮ → Allow restricted settings` চালু করুন।
3. অ্যাপের **`সেটআপ`** ট্যাব থেকে **SMS অনুমতি**, **নোটিফিকেশন**, এবং **Battery Optimization (Unrestricted)** চালু করুন।
4. অ্যাপের **`অ্যাডমিন`** ট্যাবে গিয়ে আপনার `https://...workers.dev` URL ও `ADMIN_PASSWORD` দিয়ে লগইন করুন।
5. **`সেটিংস ও API`** → বিকাশ/নগদ নম্বর সেভ করুন → **`ডিভাইস`** → QR কোড তৈরি করুন → **`ফরোয়ার্ডার`** ট্যাবে স্ক্যান করে `সংযোগ পরীক্ষা` চাপুন।

---

## ৪. আসল SMS ফরম্যাট যাচাই
ডিফল্ট `sms_parser_rules` খসড়া হিসেবে আছে। লাইভ পেমেন্ট নেওয়ার আগে বিকাশ ও নগদের আসল (ব্যক্তিগত নম্বর ঢেকে) টাকা পাওয়ার SMS মিলিয়ে নিন—এতে APK বদলাতে হবে না।
