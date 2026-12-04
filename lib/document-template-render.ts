import {
  documentText as esc,
  signatureFields,
  type TemplateDesign,
} from "./document-template-design";
export type DocumentValues = Record<string, string>;
export function renderTemplate(
  d: TemplateDesign,
  values: DocumentValues,
  images: DocumentValues = {},
  preview = false,
) {
  const replace = (text: string) =>
    esc(text)
      .replace(/{{\s*([^{}]+?)\s*}}/g, (_, key) => esc(values[key] || ""))
      .replace(/\n/g, "<br>");
  const image = (key: string) =>
    images[key]
      ? '<img alt="' +
        esc(key.replaceAll("_", " ")) +
        '" src="' +
        esc(images[key]) +
        '">'
      : "";
  const results = values.results_html || "";
  const field = (f: TemplateDesign["fields"][number]) => {
    const html =
      f.key === "wording"
        ? replace(d.body)
        : f.key === "text"
        ? replace(f.text)
        : d.documentKind && ["fee_items","earnings_table","deductions_table"].includes(f.key)
          ? values[f.key+"_html"] || ""
        : f.key === "results"
          ? results
          : f.key === "logo" ||
              f.key === "photo" ||
              f.key.startsWith("award_") ||
              signatureFields.includes(f.key)
            ? image(f.key)
            : esc(values[f.key] || "");
    return (
      '<div class="placed' + (f.height ? ' bounded' : '') + '" style="' + (f.lineHeight ? 'line-height:'+f.lineHeight+';' : '') + (f.height ? 'height:' + f.height + '%;' : '') + (f.color ? 'color:' + f.color + ';' : '') + 'left:' +
      f.x +
      "%;top:" +
      f.y +
      "%;width:" +
      f.width +
      "%;font-size:" +
      f.fontSize +
      "pt;text-align:" +
      f.align +
      ";font-weight:" +
      (f.bold ? 700 : 400) +
      '">' +
      html +
      "</div>"
    );
  };
  const body = d.fields.length
    ? d.fields.map(field).join("")
    : '<div class="flow">' +
      (d.header === "school"
        ? "<header>" +
          image("logo") +
          "<div><h1>" +
          esc(values.school) +
          "</h1><h3>" +
          esc(values.campus) +
          "</h3><p>" +
          esc(values.address) +
          "</p><p>" +
          [values.email, values.phone, values.website]
            .filter(Boolean)
            .map(esc)
            .join(" · ") +
          "</p></div></header>"
        : "") +
      "<h2>" +
      esc(d.title) +
      '</h2><div class="wording">' +
      replace(d.body) +
      "</div>" +
      results +
      "<footer>" +
      d.signatures
        .map(
          (k) =>
            "<div>" +
            image(k) +
            "<span>" +
            esc(k.replaceAll("_", " ")) +
            "</span></div>",
        )
        .join("") +
      '</footer><p class="serial">' +
      esc(values.serial) +
      " · " +
      esc(values.issue_date) +
      "</p></div>";
  const background = images.background || d.bundledBackground;
  const bg = background
    ? '<img class="artwork" alt="Template design" src="' +
      esc(background) +
      '">'
    : "";
  return (
    '<!doctype html><html lang="' +
    d.language +
    '" dir="' +
    (d.language === "ur" ? "rtl" : "ltr") +
    '"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' +
    esc(d.title) +
    "</title><style>" +
    "@page{size:A4 " +
    d.orientation +
    ';margin:0}*{box-sizing:border-box}body{margin:0;background:#e8ebed;font-family:"' +
    esc(d.fontFamily || "Arial") +
    '",' + (["Georgia", "Times New Roman"].includes(d.fontFamily || "") ? '"Times New Roman",serif' : '"Noto Nastaliq Urdu",sans-serif') + ';color:#17252b}.page{position:relative;width:' +
    (d.orientation === "landscape"
      ? "297mm;min-height:210mm"
      : "210mm;min-height:297mm") +
    ";margin:16px auto;background:white;overflow:hidden}.artwork{position:absolute;inset:0;width:100%;height:100%;object-fit:fill}.placed{position:absolute;white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.4}.bounded{overflow:hidden}.bounded img{height:100%}.placed table{font-size:inherit;background:#fffdf4;margin:0;table-layout:fixed;line-height:1.2}.placed table th{background:#07553b;color:white}.placed table td,.placed table th{padding:.17em .3em;overflow-wrap:anywhere}.placed table tbody tr:nth-child(even){background:#e4f1e8}.placed table td:first-child{font-weight:bold}.placed img{max-width:100%;max-height:30mm;object-fit:contain}.flow{position:relative;padding:" +
    (d.margin ?? 16) +
    "mm;min-height:inherit}header{display:flex;align-items:center;gap:5mm;border-bottom:2px solid #246653;padding-bottom:5mm}header img{width:24mm;max-height:30mm;object-fit:contain}h1{font-size:21pt;margin:0}h2{text-align:center;font-size:24pt;margin:12mm 0 9mm}h3{margin:2mm 0;font-size:13pt}p{margin:2mm 0}header p{font-size:10pt}.wording{font-size:" +
    (d.bodyFontSize ?? 13) +
    "pt;line-height:1.9;white-space:normal;overflow-wrap:anywhere}footer{display:flex;justify-content:space-between;margin-top:20mm;gap:8mm}footer div{display:flex;align-items:center;flex-direction:column;min-width:30mm}footer img{max-width:40mm;height:18mm;object-fit:contain}footer span{font-size:10pt;margin-top:2mm;text-transform:capitalize}.serial{margin-top:8mm;font-size:9pt;color:#46545a}table{width:100%;border-collapse:collapse;margin-top:6mm;font-size:10pt}td,th{border:1px solid #93a59e;padding:2mm;text-align:start}tr{break-inside:avoid}.actions{position:fixed;bottom:10px;left:10px;display:flex;gap:8px}.actions button{padding:10px 18px;background:#204e43;color:white;border:0;border-radius:6px}.preview{position:fixed;top:0;right:0;background:#fff3c7;padding:4px 9px;z-index:3;font-size:12px}@media print{body{background:white}.page{margin:0}.actions,.preview{display:none}}@media screen and (max-width:800px){.page{zoom:.65}}</style></head><body>" +
    (preview ? '<div class="preview">Preview · unissued</div>' : "") +
    '<main class="page">' +
    bg +
    body +
    '</main><script>function fit(){document.querySelectorAll(".bounded").forEach(e=>{let n=parseFloat(getComputedStyle(e).fontSize);while((e.scrollHeight>e.clientHeight+1||e.scrollWidth>e.clientWidth+1)&&n>8){n-=.5;e.style.fontSize=n+"px"}})}window.addEventListener("load",fit);window.addEventListener("beforeprint",fit);fit();</script><nav class="actions"><button onclick="window.print()">Print / Save PDF</button></nav></body></html>'
  );
}
