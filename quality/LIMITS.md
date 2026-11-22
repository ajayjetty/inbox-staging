# Every limit in the code that can stop something (QUALITY.md J4)

Nothing here cuts off a task part way. Each refuses one input at the door and says why.

| Limit | Value | Who sets it | What the person sees |
|---|---|---|---|
| Chat messages per caller | 15 per 10 minutes | Operator: `INBOX_LIMIT_CHAT_PER_10_MIN` | Visitor is asked to wait. The business gets a warning in its alerts |
| Enquiries per caller | 5 per hour | Operator: `INBOX_LIMIT_ENQUIRY_PER_HOUR` | The same |
| Inbound mail or texts per provider | 60 a minute | Code | 429, so the provider retries. Nothing is lost if it does |
| Sign-in tries per caller | 10 per 10 minutes | Code | Asked to wait |
| One chat message | 800 characters | Code | Told the limit |
| One text | 10 parts | Code | Told to shorten it or send an email |
| A request body | 200 kB public, 8 MB staff and inbound mail | Code | "That is too large." |
| API key | 300 requests a minute | Code | 429 with the reason |

There is no limit per account per day (owner's ruling R3). No limit is based on model cost.
