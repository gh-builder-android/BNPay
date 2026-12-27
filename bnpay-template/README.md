# BNPay টেমপ্লেট

প্রতিটি ওয়েবসাইটের জন্য:

1. BNPay অ্যাডমিনে নতুন প্রজেক্ট বানান।
   - Webhook URL: `https://<worker-link>/webhook`
   - Allowed redirect domains: আপনার সাইটের ডোমেইন (যেমন `omor.is-a.dev`)
2. `wrangler.toml`-এ `name` ও `SITE_URL` (https) দিন।
3. `worker.js`-এ `PRODUCTS`-এ পণ্য ও দাম দিন।
4. Worker deploy করে দুটো secret যোগ করুন: `BNPAY_API_KEY`, `BNPAY_WEBHOOK_SECRET`
5. `bnpay.js`-এ Worker লিংক বসিয়ে সাইটে যোগ করুন, আর বাটনে `bnpayBuy('premium')` দিন।

## সতর্কতা
- API key বা webhook secret কখনো `bnpay.js` বা GitHub-এ রাখবেন না।
- ব্রাউজারে "পেমেন্ট সফল" দেখে শুধু বার্তা দেখান। আসল প্রিমিয়াম ফাইল বা ডেটা Worker থেকে যাচাই করে দিন।

## শুধু ফোন দিয়ে ফ্রি deploy (Cloudflare Dashboard)
1. Workers & Pages → Create → Worker ("Hello World") → Deploy
2. Edit code → সব মুছে `worker.js` পেস্ট → Deploy
3. Settings → Variables and Secrets:
   - Text: `BNPAY_URL` (গেটওয়ের লিংক, শেষে / ছাড়া), `SITE_URL` (https)
   - Secret: `BNPAY_API_KEY`, `BNPAY_WEBHOOK_SECRET`
4. Settings → Runtime → Compatibility flags: `global_fetch_strictly_public`
5. (ভালো হয়) KV namespace বানিয়ে `ORDERS` নামে binding দিন

## একই Cloudflare অ্যাকাউন্ট হলে
গেটওয়ের `worker/wrangler.toml`-এও flag দিন, নইলে webhook পৌঁছাবে না:
`compatibility_flags = ["nodejs_compat", "global_fetch_strictly_public"]`

## ফ্রি সীমা
Workers Free: দিনে ১,০০,০০০ request, প্রতি request-এ 10 ms CPU।
