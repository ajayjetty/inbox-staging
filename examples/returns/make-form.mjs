// Makes the made-up returns form used by this example. Run it again if you want to change the form:
//   node examples/returns/make-form.mjs
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const require = createRequire(import.meta.url);
const { PDFDocument, StandardFonts } = require("pdf-lib");

const pdf = await PDFDocument.create();
const page = pdf.addPage([595, 842]);
const font = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold);
const form = pdf.getForm();
page.drawText("Harbor Bikes", { x: 50, y: 780, size: 20, font: bold });
page.drawText("Returns form (a made-up form for the Inbox example)", { x: 50, y: 758, size: 11, font });
let y = 700;
const text = (label, name) => { page.drawText(label, { x: 50, y: y + 5, size: 11, font }); form.createTextField(name).addToPage(page, { x: 200, y, width: 320, height: 20 }); y -= 38; };
text("Full name", "Full name"); text("Email", "Email"); text("Order number", "Order number"); text("Order date", "Order date"); text("Refund amount", "Refund amount"); text("Reason for return", "Reason for return");
page.drawText("Item is unused", { x: 50, y: y + 3, size: 11, font }); form.createCheckBox("Item unused").addToPage(page, { x: 200, y, width: 16, height: 16 }); y -= 38;
page.drawText("Refund to", { x: 50, y: y + 5, size: 11, font }); const d = form.createDropdown("Refund to"); d.addOptions(["Card", "Store credit"]); d.addToPage(page, { x: 200, y, width: 320, height: 20 }); y -= 38;
text("Date", "Date");
page.drawText("Customer signature: ____________________________", { x: 50, y: y - 20, size: 11, font });
const out = path.join(path.dirname(fileURLToPath(import.meta.url)), "returns-form.pdf");
writeFileSync(out, await pdf.save());
console.log("Wrote", out);
