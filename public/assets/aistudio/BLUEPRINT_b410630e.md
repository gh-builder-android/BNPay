# Blueprint: নিজের হোস্টে চলা বিকাশ/নগদ পেমেন্ট গেটওয়ে

## ০. এজেন্টের জন্য নির্দেশ
- নিচের ধাপ ক্রমানুসারে বানাও। প্রতিটি ধাপে টেস্ট পাস করিয়ে তারপর পরের ধাপে যাও।
- কোনো গোপন কী, নম্বর বা পাসওয়ার্ড রিপোতে কমিট করবে না।
- SMS-এর ফরম্যাট অনুমান করবে না। মালিকের কাছ থেকে আসল নমুনা SMS (ব্যক্তিগত তথ্য ঢেকে) চেয়ে নেবে।

## ১. লক্ষ্য
- একটি GitHub রিপো, যেটা যে কেউ fork করে নিজের Cloudflare অ্যাকাউন্টে চালাতে পারবে।
- প্রতিটি ডিপ্লয়মেন্ট সম্পূর্ণ আলাদা: নিজের সার্ভার, ডাটাবেস, নম্বর ও কী।
- সবার জন্য একই Android APK। সার্ভার URL ও ডিভাইস কী দিলে নিজের সার্ভারে যুক্ত হবে।
- ফ্রি প্ল্যানে চলবে।

## ২. প্রযুক্তি
| অংশ | প্রযুক্তি |
|---|---|
| API | Cloudflare Workers, TypeScript, Hono |
| ডাটাবেস | Cloudflare D1 |
| অ্যাডমিন ও পেমেন্ট পেজ | React, Vite, Tailwind (Workers static assets) |
| SMS অ্যাপ | Kotlin, Room, WorkManager |
| APK বিল্ড | GitHub Actions, GitHub Releases |

## ৩. রিপোর গঠন
```
/worker      API ও ডাটাবেস migration
/web         অ্যাডমিন প্যানেল ও পেমেন্ট পেজ
/android     SMS অ্যাপ
/docs        সেটআপ গাইড (বাংলা), API গাইড
/.github/workflows
```

## ৪. ডাটাবেস টেবিল
- `settings`: ব্যবসার নাম, লোগো, বিকাশ/নগদ নম্বর, অর্ডারের মেয়াদ
- `projects`: নাম, API key-এর hash, webhook URL, webhook secret, অনুমোদিত redirect ডোমেইন, চালু/বন্ধ
- `orders`: project, amount (পয়সায়, integer), method, status, trx_id, expires_at, metadata
- `payments`: method, trx_id, amount, sender, raw_sms, received_at, order_id; `UNIQUE(method, trx_id)`
- `devices`: নাম, কী, last_seen
- `webhook_logs`, `audit_logs`

অর্ডারের অবস্থা: `pending` → `submitted` → `paid` / `review` / `expired`

## ৫. API
| Endpoint | কাজ | যাচাই |
|---|---|---|
| `POST /api/v1/orders` | অর্ডার তৈরি, `pay_url` ফেরত | প্রজেক্ট API key |
| `GET /api/v1/orders/:id` | অবস্থা দেখা | প্রজেক্ট API key, নিজের অর্ডার শুধু |
| `POST /pay/:id/submit` | গ্রাহকের TrxID জমা | অনুমান-অযোগ্য order id, rate limit |
| `POST /device/sms` | SMS গ্রহণ | ডিভাইস কী + HMAC + timestamp |
| `POST /device/ping` | ডিভাইস অনলাইন কিনা | ডিভাইস কী + HMAC |
| `/admin/*` | প্যানেল | অ্যাডমিন সেশন |

## ৬. যাচাইয়ের নিয়ম
1. TrxID, method ও amount তিনটাই মিললে তবেই `paid`।
2. একটি payment শুধু একটি অর্ডারে লাগবে (atomic update)।
3. TrxID আগে জমা, SMS পরে এলে: SMS আসামাত্র মেলাবে।
4. টাকা কম-বেশি হলে `review`, অ্যাডমিন সিদ্ধান্ত নেবে।
5. অর্ডার তৈরির অনেক আগের SMS নেবে না।
6. `paid` হলে HMAC-signed webhook পাঠাবে, ব্যর্থ হলে Cron Trigger দিয়ে আবার চেষ্টা।

## ৭. অ্যাডমিন প্যানেল
- ড্যাশবোর্ড: আজ ও মাসের আয়, অপেক্ষমাণ অর্ডার, ডিভাইস অনলাইন/অফলাইন
- অর্ডার ও পেমেন্ট: সার্চ, ফিল্টার, হাতে অনুমোদন/বাতিল (audit log সহ)
- প্রজেক্ট: প্রতিটি অ্যাপ/ওয়েবসাইটের আলাদা API key; তৈরি করার সময় একবার দেখাবে, কপি, বদল, বন্ধ
- ডিভাইস: QR কোড দিয়ে অ্যাপ যুক্ত করা, কী বাতিল
- সেটিংস ও API ডকুমেন্টেশন (কপি করার মতো কোড সহ)
- মোবাইলে সুন্দর, ডার্ক মোড, বাংলা

লগইন: `ADMIN_PASSWORD` ও `SESSION_SECRET` Cloudflare secret হিসেবে, HttpOnly cookie, ভুল চেষ্টায় সীমা।

## ৮. পেমেন্ট পেজ
ব্যবসার নিজের নাম ও লোগো, বিকাশ/নগদ বাছাই, পরিমাণ ও নম্বর কপি, ধাপে ধাপে নির্দেশ, TrxID বক্স, লাইভ অবস্থা। বিকাশ বা নগদের অফিসিয়াল পেজ নকল করবে না, পিন বা OTP কখনো চাইবে না।

## ৯. Android অ্যাপ
- সেটআপ: QR স্ক্যান, অথবা সার্ভার URL ও ডিভাইস কী লেখা। শুধু HTTPS।
- শুধু `bKash` ও `NAGAD` sender-এর SMS পাঠাবে; অন্য SMS পড়ে পাঠাবে না।
- SMS পার্স হবে সার্ভারে, যাতে ফরম্যাট বদলালে APK বদলাতে না হয়। শুধু টাকা পাওয়ার SMS গণ্য হবে।
- অফলাইনে queue, পরে retry।
- কী Android Keystore দিয়ে এনক্রিপ্ট।
- স্ক্রিনে সংযোগের অবস্থা, পাঠানো SMS-এর তালিকা, বন্ধ করার বোতাম।
- গাইডে থাকবে: Restricted settings অনুমতি, battery optimization বন্ধ।

## ১০. Fork ও ডিপ্লয়
- README-তে "Deploy to Cloudflare" বোতাম; D1 তৈরি ও migration স্বয়ংক্রিয়।
- APK মূল রিপোর Releases থেকে নামবে (fork করলে release কপি হয় না)।
- APK একই signing key দিয়ে সাইন হবে; key থাকবে GitHub Secrets-এ।
- সেটআপ: fork → deploy → secret দাও → প্যানেলে নম্বর দাও → APK ইনস্টল → QR স্ক্যান → টেস্ট।

## ১১. কাজের ধাপ ও পরীক্ষা
1. ডাটাবেস ও অর্ডার API
2. SMS গ্রহণ, পার্সার, মেলানো
3. পেমেন্ট পেজ
4. অ্যাডমিন প্যানেল
5. Android অ্যাপ
6. Webhook, ডিপ্লয়, ডকুমেন্টেশন

টেস্টে অবশ্যই থাকবে: একই TrxID দুবার, ভুল amount, নকল sender, ভুল HMAC, পুরনো timestamp, মেয়াদোত্তীর্ণ অর্ডার, দেরিতে আসা SMS, একসাথে দুটি জমা।
