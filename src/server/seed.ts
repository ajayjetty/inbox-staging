/**
 * Made-up demo data. Every name, address and number here is invented: addresses end in example.com or .example, and
 * phone numbers are in the 555-01xx range kept for fiction. The conversations are made by calling the same functions
 * a real chat, mail or text goes through, so loading the demo also exercises each path.
 */
import { sys } from "./db";
import { hashPassword } from "./auth";
import { accountById, takeChatMessage, takeEmail, takeText } from "./inbound";
import { inboxAddressFor } from "./emailAddress";
import { saveWordGroups, saveArticle } from "./knowledge";

export const DEMO = {
  a: { name: "Harbor Bikes", chatKey: "demo-harbor-bikes", textLine: "+12025550100", user: { name: "Maya", email: "maya@harborbikes.example", password: "demo-harbor-bikes" },
    second: { name: "Leo", email: "leo@harborbikes.example", password: "demo-harbor-bikes-2" } },
  b: { name: "Quill Stationery", chatKey: "demo-quill-stationery", textLine: "+12025550101", user: { name: "Sam", email: "sam@quill.example", password: "demo-quill-stationery" } },
} as const;

const ARTICLES_A = [
  { title: "Opening hours", body: "We are open Tuesday to Saturday, 10am to 6pm. We are closed on Sunday and Monday.\n\nOn public holidays the shop is closed. The workshop keeps the same hours as the shop." },
  { title: "Returns", body: "You can return an unused item within 30 days with the receipt for a full refund to the card you paid with.\n\nBikes that have been ridden cannot be returned, but they are covered by the warranty." },
  { title: "Shipping", body: "We ship parts and accessories within the country. Orders placed before noon leave the same working day.\n\nWe do not ship complete bikes. Bikes are collected from the shop so we can fit them to you." },
  { title: "Repairs and service", body: "A standard service takes two working days. Book a slot by replying with the day that suits you, and bring the bike in by 11am.\n\nPuncture repairs are done while you wait when the workshop is open." },
  { title: "Warranty", body: "Frames carry a five year warranty against manufacturing faults. Parts carry one year.\n\nThe warranty does not cover wear, crashes or bikes serviced with non-standard parts." },
];
const ARTICLES_B = [
  { title: "Delivery", body: "Orders are posted within two working days. Delivery is free on orders over 40 dollars." },
  { title: "Custom printing", body: "We print names on notebooks. Custom printing adds three working days to an order and custom items cannot be returned." },
];

export async function seedDemo(): Promise<{ accountA: number; accountB: number }> {
  const existing = (await sys((q) => q.query<{ id: number }>(`SELECT id FROM accounts ORDER BY id`))).rows;
  if (existing.length >= 2) return { accountA: existing[0].id, accountB: existing[1].id };

  const ids: number[] = [];
  for (const d of [DEMO.a, DEMO.b]) {
    const id = (await sys((q) => q.query<{ id: number }>(`INSERT INTO accounts (name, chat_key, text_line) VALUES ($1,$2,$3) RETURNING id`, [d.name, d.chatKey, d.textLine]))).rows[0].id;
    await sys((q) => q.query(`INSERT INTO users (account_id, email, name, password_hash) VALUES ($1,$2,$3,$4)`, [id, d.user.email, d.user.name, hashPassword(d.user.password)]));
    ids.push(id);
  }
  // A second person on the first account, so assignment has someone to assign to.
  await sys((q) => q.query(`INSERT INTO users (account_id, email, name, password_hash, role) VALUES ($1,$2,$3,$4,'agent')`, [ids[0], DEMO.a.second.email, DEMO.a.second.name, hashPassword(DEMO.a.second.password)]));
  await sys((q) => q.query(`INSERT INTO saved_replies (account_id, title, body) VALUES ($1,$2,$3), ($1,$4,$5)`, [ids[0],
    "Thanks, looking into it", "Hi {{first_name}},\n\nThanks for getting in touch. I am looking into this now and will come back to you today. Your reference is ticket {{ticket_number}}.\n\n{{agent_name}}, {{business_name}}",
    "Ready to collect", "Hi {{first_name}},\n\nYour bike is ready to collect. We are open Tuesday to Saturday, 10am to 6pm.\n\n{{agent_name}}, {{business_name}}"]));
  const [a, b] = ids;
  // The demo turns auto-answers on, as a business may, to show the chat. A new account starts with them off.
  await sys((q) => q.query(`UPDATE accounts SET web_chat_mode = 'answer' WHERE id = ANY($1::int[])`, [ids]));
  for (const art of ARTICLES_A) await saveArticle(a, art);
  for (const art of ARTICLES_B) await saveArticle(b, art);
  // The shop's own words: its articles say "item", its customers say what the item is.
  await saveWordGroups(a, [["item", "helmet", "lock", "light", "pump", "bell"], ["refund", "money back"]]);

  const A = (await accountById(a))!, B = (await accountById(b))!;
  // Website chat: one question the knowledge base answers, one it cannot.
  await takeChatMessage(A, "demo-visitor-0001", "What are your opening hours?");
  await takeChatMessage(A, "demo-visitor-0002", "Do you sell electric scooters?", { name: "Tom Okafor", email: "tom.okafor@example.com" });
  // Email in: lands as a conversation with a draft waiting for a yes.
  await takeEmail({ to: inboxAddressFor(A), from: "Priya Raman <priya.raman@example.com>", subject: "Return a helmet", text: "Hello, I bought a helmet last week and it is too small. Can I return it? I still have the receipt.", messageId: "demo-mail-1" });
  await takeEmail({ to: inboxAddressFor(A), from: "Lena Fischer <lena.fischer@example.com>", subject: "Service booking", text: "Hi, how long does a standard service take? I need the bike back by Friday.", messageId: "demo-mail-2" });
  // Text in.
  await takeText({ from: "+12025550143", to: DEMO.a.textLine, body: "Hi, do you ship a complete bike to my home?", sid: "demo-text-1" });
  await takeText({ from: "+12025550177", to: DEMO.a.textLine, body: "STOP", sid: "demo-text-2" });
  // The second account has its own conversation, so the wall has something to hide.
  await takeEmail({ to: inboxAddressFor(B), from: "Noor Haddad <noor.haddad@example.com>", subject: "Printed notebooks", text: "Can you print a name on a notebook, and how long does it take?", messageId: "demo-mail-3" });
  return { accountA: a, accountB: b };
}
