# BNPay শপ ও পেমেন্ট বাটন টেমপ্লেট (`templates/shop-worker/`)

এই ফোল্ডারটি কপি করে আপনি **সম্পূর্ণ ফ্রিতে** Cloudflare Workers-এ আপনার যেকোনো ওয়েবসাইট, ডিজিটাল শপ বা পেমেন্ট বাটন চালাতে পারবেন — **একই কিংবা ভিন্ন ভিন্ন Cloudflare অ্যাকাউন্টে**, একাধিক প্রজেক্টের জন্য।

## কীভাবে ব্যবহার করবেন (মোবাইল থেকেও করা যাবে)

1. আপনার GitHub-এ একটি নতুন রিপো তৈরি করুন এবং `templates/shop-worker/` এর ভেতরের সব ফাইল সেখানে কপি করুন।
2. `deploy.yml.example` ফাইলটি আপনার নতুন রিপোর `.github/workflows/deploy.yml` নামে সেভ করুন।
3. GitHub রিপোর **Settings → Secrets and variables → Actions**-এ গিয়ে নিচের মানগুলো বসান:

### Secrets (গোপন কী)
| নাম | কোথায় পাবেন |
|---|---|
| `CLOUDFLARE_API_TOKEN` | Cloudflare Dashboard → My Profile → API Tokens (Workers Scripts Edit) |
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare Dashboard → Workers & Pages → ডান পাশে Account ID |
| `BNPAY_API_KEY` | BNPay অ্যাডমিন প্যানেল → প্রজেক্ট তৈরি করার পর প্রাপ্ত `bnp_live_...` |
| `BNPAY_WEBHOOK_SECRET` | BNPay অ্যাডমিন প্যানেল → প্রজেক্ট তৈরি করার পর প্রাপ্ত `whsec_...` |

### Variables (ঐচ্ছিক — কাস্টম নামের জন্য)
| নাম | উদাহরণ |
|---|---|
| `WORKER_NAME` | `my-ebook-shop` (প্রতি প্রজেক্টে আলাদা নাম দিন) |
| `BNPAY_URL` | `https://bnpay-gateway.your-name.workers.dev` |
| `SITE_URL` | `https://my-ebook-shop.your-name.workers.dev` |

4. GitHub **Actions** ট্যাব থেকে **Deploy BNPay Shop Worker** চালান।
5. ডেপ্লয় হয়ে গেলে BNPay অ্যাডমিন প্যানেলে ওই প্রজেক্টের Webhook URL হিসেবে দিন:
   `https://<আপনার-worker-url>/webhook`

## যেকোনো ওয়েবসাইটে পেমেন্ট বাটন বসানো
```html
<script src="https://my-ebook-shop.your-name.workers.dev/bnpay.js" defer></script>
<button data-bnpay-amount="199.00" data-bnpay-ref="ORDER-101">এখনই কিনুন</button>
```

> **টিপস:** `bnpay.js` নিরাপদভাবে `defer`, `async` বা সাধারণ স্ক্রিপ্ট ট্যাগ সবভাবেই কাজ করে। আর Webhook সিগনেচার (`X-BNPay-Signature` + `X-BNPay-Timestamp`) স্বয়ংক্রিয়ভাবে যাচাই করা হয়।
