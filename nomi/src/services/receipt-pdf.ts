import { discrepancy, split, usd, type Receipt } from "./expense.service";

const clean = (value: unknown) =>
  String(value ?? "")
    .normalize("NFKD")
    .replace(/[^\x20-\x7e]/g, "?")
    .replace(/([\\()])/g, "\\$1");

function money(cents: number) {
  return usd(cents).replace("$", "$");
}

function row(left: string, right: string, width = 45) {
  const space = Math.max(1, width - left.length - right.length);
  return (left + " ".repeat(space) + right).slice(0, width);
}

export function receiptPdf(order: Receipt, groupName: string) {
  const subtotal = order.basket.lines.reduce(
    (sum, line) => sum + (line.actualCents ?? line.unit * line.quantity),
    0,
  );
  const { total, shares } = split(order.basket, order.fee);
  const payer = order.basket.members.find((m) => m.id === order.payer)?.name;
  const lines = [
    "                    NOMI",
    "              GROUP GROCERY RECEIPT",
    "---------------------------------------------",
    groupName,
    `Order #${order.id}`,
    new Date(order.created).toLocaleString("en-US", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "America/New_York",
    }),
    `Status: ${order.status.toUpperCase()}`,
    "---------------------------------------------",
    ...order.basket.lines.flatMap((line) => {
      const amount = line.actualCents ?? line.unit * line.quantity;
      return [
        line.name.slice(0, 45),
        row(
          `${line.delivery?.quantity ?? line.quantity} x ${money(line.unit)}`,
          money(amount),
        ),
        ...(line.delivery
          ? [
              row("Charged", money(line.delivery.charged)),
              row("Refund received", money(line.delivery.refunded)),
              row(
                "Claim outstanding",
                money(discrepancy(line, line.delivery).claim),
              ),
              ...(line.delivery.wrong
                ? ["Wrong item: " + line.delivery.wrong.slice(0, 30)]
                : []),
            ]
          : []),
      ];
    }),
    "---------------------------------------------",
    row("SUBTOTAL", money(subtotal)),
    row("FEES / TAXES", money(order.fee)),
    row("TOTAL", money(total)),
    "---------------------------------------------",
    `Payer: ${payer ?? "Group member"}`,
    "EXPENSE SPLIT",
    ...shares
      .filter((share) => share.cents > 0)
      .map((share) => row(share.name.slice(0, 31), money(share.cents))),
    "---------------------------------------------",
    order.expensePosted ? "Split recorded in Nomi Expenses" : "Estimated split",
    "Thank you for shopping together with Nomi",
  ];
  const chunks: string[][] = [];
  for (let index = 0; index < lines.length; index += 48)
    chunks.push(lines.slice(index, index + 48));

  const objects: string[] = [];
  const add = (body: string) => (objects.push(body), objects.length);
  const catalog = add("");
  const pages = add("");
  const font = add("<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>");
  const pageIds: number[] = [];
  for (const pageLines of chunks) {
    const content = [
      "BT",
      "/F1 9 Tf",
      "24 690 Td",
      "13 TL",
      ...pageLines.flatMap((line) => [`(${clean(line)}) Tj`, "T*"]),
      "ET",
    ].join("\n");
    const contentId = add(
      `<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`,
    );
    pageIds.push(
      add(
        `<< /Type /Page /Parent ${pages} 0 R /MediaBox [0 0 360 720] /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${contentId} 0 R >>`,
      ),
    );
  }
  objects[catalog - 1] = `<< /Type /Catalog /Pages ${pages} 0 R >>`;
  objects[pages - 1] =
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`;
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((body, index) => {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${index + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  pdf += offsets
    .slice(1)
    .map((offset) => String(offset).padStart(10, "0") + " 00000 n \n")
    .join("");
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(pdf, "ascii");
}
