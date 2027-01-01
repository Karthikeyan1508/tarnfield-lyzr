// Small synthetic one-page fixture. Scans contain only a JPEG with no text layer.
export function pdfFixture(content) {
  const scan = Buffer.isBuffer(content)
  const stream = scan
    ? "q 600 0 0 300 0 460 cm /Scan Do Q"
    : "BT /F1 12 Tf 30 750 Td 19 TL " +
      content
        .map((line) => "(" + line.replace(/[()\\]/g, "\\$&") + ") Tj T*")
        .join(" ") +
      " ET"
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 780] /Contents 4 0 R /Resources << " +
      (scan ? "/XObject << /Scan 5 0 R >>" : "/Font << /F1 5 0 R >>") +
      " >> >>",
    "<< /Length " + stream.length + " >>\nstream\n" + stream + "\nendstream",
    scan
      ? "<< /Type /XObject /Subtype /Image /Width 1200 /Height 600 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length " +
        content.length +
        " >>\nstream\n" +
        content.toString("latin1") +
        "\nendstream"
      : "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ]
  let pdf = "%PDF-1.4\n",
    xref = "xref\n0 6\n0000000000 65535 f \n"
  for (const [i, obj] of objects.entries()) {
    xref += String(pdf.length).padStart(10, "0") + " 00000 n \n"
    pdf += i + 1 + " 0 obj\n" + obj + "\nendobj\n"
  }
  return Buffer.from(
    pdf +
      xref +
      "trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n" +
      pdf.length +
      "\n%%EOF",
    "latin1"
  )
}
