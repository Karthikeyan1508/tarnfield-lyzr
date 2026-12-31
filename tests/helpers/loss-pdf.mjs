// Minimal one-page ASCII PDF for exercising the real text extractor with
// different dates, applicants, counts and coverage in isolated tests.
export function lossPDF(packet, issued, options = {}) {
  const lines = [
    "SYNTHETIC TEST REPORT " + packet.reference,
    "Loss history",
    packet.name,
    "Observation period " + (options.period ?? "01 Mar 2022 to 28 Feb 2027"),
    "Report issued " + issued,
    "Lines covered " +
      (options.coverage ?? "Commercial property and general liability"),
    "Reported claims " + (options.claims ?? packet.claimCount),
  ]
  const stream =
    "BT /F1 12 Tf 48 740 Td 24 TL\n" +
    lines.map((line) => "(" + line + ") Tj T*").join("\n") +
    "\nET\n"
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Length " + stream.length + " >>\nstream\n" + stream + "endstream",
  ]
  let source = "%PDF-1.4\n",
    xref = "xref\n0 6\n0000000000 65535 f \n"
  for (const [index, value] of objects.entries()) {
    xref += String(source.length).padStart(10, "0") + " 00000 n \n"
    source += index + 1 + " 0 obj\n" + value + "\nendobj\n"
  }
  return new File(
    [
      source +
        xref +
        "trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n" +
        source.length +
        "\n%%EOF\n",
    ],
    "updated-loss.pdf",
    { type: "application/pdf" }
  )
}
