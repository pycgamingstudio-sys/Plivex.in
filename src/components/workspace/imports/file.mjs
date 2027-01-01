export function parseCsv(input) {
  const text = input.replace(/^\uFEFF/, "");
  const separator = text.split(/\r?\n/,1)[0].includes("\t") ? "\t" : ",";
  const rows = [];
  let row = [], field = "", quoted = false;
  for (let i=0;i<=text.length;i++) {
    const char=text[i];
    if (char === '"') {
      if (quoted && text[i+1] === '"') { field+='"';i++; }
      else if (quoted || !field) quoted=!quoted;
      else throw new Error("Unexpected quote in CSV.");
    } else if (!quoted && (char===separator || char==="\n" || char===undefined)) {
      row.push(field.trim());field="";
      if (char!==separator) { if(row.some(Boolean)) rows.push(row);row=[]; }
    } else if (char!==undefined) field+=char;
  }
  if (quoted) throw new Error("A CSV field has an unclosed quote.");
  return rows;
}
export async function readImportFile(file) {
  if (file.size>2_000_000) throw new Error("Pick a file under 2 MB.");
  if (!file.name.toLowerCase().endsWith(".xlsx")) return parseCsv(await file.text());
  const {unzipSync,strFromU8}=await import("fflate");
  const files=unzipSync(new Uint8Array(await file.arrayBuffer()),{filter:entry=>
    entry.originalSize<=4_000_000 && ["xl/worksheets/sheet1.xml","xl/sharedStrings.xml"].includes(entry.name)});
  const xml=path=>files[path] ? new DOMParser().parseFromString(strFromU8(files[path]),"application/xml") : null;
  const strings=[...(xml("xl/sharedStrings.xml")?.getElementsByTagName("si")||[])].map(node=>node.textContent);
  const sheet=xml("xl/worksheets/sheet1.xml");
  if(!sheet || sheet.getElementsByTagName("parsererror").length)throw new Error("The first Excel sheet could not be read.");
  return [...sheet.getElementsByTagName("row")].slice(0,252).map(node=>{
    const row=[];
    for(const cell of node.getElementsByTagName("c")){
      const ref=cell.getAttribute("r")?.match(/^[A-Z]{1,2}/)?.[0];
      if(!ref)continue;
      const index=[...ref].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0)-1;
      const value=cell.getElementsByTagName("v")[0]?.textContent || "";
      row[index]=cell.getAttribute("t")==="s"?strings[Number(value)]||"":cell.getAttribute("t")==="inlineStr"?cell.getElementsByTagName("is")[0]?.textContent||"":value;
    }
    return Array.from(row,v=>v||"");
  }).filter(row=>row.some(Boolean));
}
const aliases={accountname:"company",companyname:"company",contactname:"name",fullname:"name",ledgername:"name",emailaddress:"email",mobile:"phone",productname:"name",itemname:"name",stockitem:"name",itemcode:"sku",salesprice:"price",openingbalance:"quantity",gstin:"gstin"};
export function suggestMapping(headers, fields) {
  return Object.fromEntries(headers.flatMap((header,i)=>{
    const normalized=header.toLowerCase().replace(/[^a-z]/g,"");
    const field=aliases[normalized] || normalized;
    return fields.includes(field)?[[i,field]]:[];
  }));
}

export function prepareImportRows(rows, mapping, width) {
  const columns = Object.entries(mapping).filter(([, key]) => key);
  const fields = columns.map(([, key]) => key);
  if (!fields.includes("name") || new Set(fields).size !== fields.length) {
    throw new Error("Map Name and use each field only once.");
  }
  return rows.map((row, index) => {
    if (row.slice(width).some(cell => String(cell ?? "").trim())) {
      throw new Error(`Data row ${index + 1} has more values than the header. Check the columns or quote text containing commas.`);
    }
    const record = Object.fromEntries(columns.map(([i, key]) => [key, String(row[i] ?? "").trim()]).filter(([, value]) => value));
    if (!record.name) throw new Error(`Data row ${index + 1} is missing a name. Fill in the Name column and upload the file again.`);
    return record;
  });
}
