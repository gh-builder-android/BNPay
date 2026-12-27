# BNPay

নিজের Cloudflare অ্যাকাউন্টে হোস্ট করা **বিকাশ ও নগদ পেমেন্ট গেটওয়ে** — একটি ওয়েব অ্যাডমিন প্যানেল, নিরাপদ পেমেন্ট পেজ, এবং **একই Android অ্যাপে (`com.bnpay.gateway`) SMS ফরোয়ার্ডার + বিল্ট-ইন অ্যাডমিন প্যানেল**।

[![Deploy to Cloudflare Workers](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/YOUR_USERNAME/bnpay)

## কাঠামো
```
/worker      Cloudflare Workers API (TypeScript, Hono, D1, Cron Trigger)
/web         React + Vite + Tailwind পেমেন্ট পেজ ও অ্যাডমিন প্যানেল
/app         BNPay Android অ্যাপ (Kotlin, Jetpack Compose, Room, WorkManager, Keystore)
/docs        বাংলা সেটআপ গাইড ও API রেফারেন্স
/.github/workflows  সাইনড APK বিল্ড ও GitHub Releases
```

## মূল বৈশিষ্ট্য
- প্রতিটি প্রজেক্টে আলাদা **ব্র্যান্ড নাম ও লোগো** (খালি থাকলে মূল `settings` থেকে নেবে)।
- একই ফোনে **bKash ও NAGAD** (SIM 1 ও SIM 2) দুটোর SMS-ই একসাথে কাজ করে।
- `UNIQUE(method, trx_id)` + atomic D1 batch update দিয়ে ডাবল-ক্রেডিট প্রতিরোধ।
- অফলাইনে **Room Queue** ও **WorkManager** retry।
- **Android Keystore (AES-256-GCM)** এনক্রিপশন ও **HMAC-SHA256 + timestamp** স্বাক্ষর।
- কখনোই বিকাশ/নগদ পিন বা OTP চাওয়া হয় না।

বিস্তারিত সেটআপ জানতে দেখুন: [docs/SETUP_BN.md](docs/SETUP_BN.md) এবং [docs/API.md](docs/API.md)।
