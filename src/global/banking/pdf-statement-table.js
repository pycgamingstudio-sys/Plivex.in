import { parseBankStatementImport } from "./statement-import.js";

const columnAliases = new Map([
  ["date","Date"],["transactiondate","Date"],["txndate","Date"],["valuedate","Date"],["postingdate","Date"],
  ["description","Description"],["narration","Description"],["particulars","Description"],["details","Description"],
  ["debit","Debit"],["withdrawals","Debit"],["withdrawal","Debit"],["debitamount","Debit"],
  ["credit","Credit"],["deposits","Credit"],["deposit","Credit"],["creditamount","Credit"],
  ["balance","Balance"],["runningbalance","Balance"],["closingbalance","Balance"],
  ["reference","Reference"],["referenceno","Reference"],["transactionid","Reference"],["utr","Reference"],
]);
const dateCell = /^(?:\d{4}-\d{2}-\d{2}|\d{1,2}[/-]\d{1,2}[/-]\d{4})$/;
const csvCell = value => '"' + String(value).replaceAll('"','""') + '"';

function groupText(items) {
  const grouped = [];
  const ordered = items.flatMap(item => {
    if (!item?.str?.trim() || !Array.isArray(item.transform) || !Number.isFinite(item.width)) return [];
    const x = item.transform[4], y = item.transform[5];
    if (!Number.isFinite(x) || !Number.isFinite(y)) return [];
    return [{ text:item.str.trim(),x,y,end:x+item.width }];
  }).sort((a,b)=>b.y-a.y||a.x-b.x);

  for (const item of ordered) {
    const last = grouped.at(-1);
    if (!last || Math.abs(last.y-item.y)>2) grouped.push({y:item.y,items:[item]});
    else last.items.push(item);
  }
  return grouped.map(line=>line.items.sort((a,b)=>a.x-b.x));
}

function headerColumns(line) {
  const columns = line.map(item=>({...item,label:columnAliases.get(item.text.toLowerCase().replace(/[^a-z]/g,""))}));
  const labels = columns.map(column=>column.label);
  if (labels[0]!=="Date" || new Set(labels).size!==labels.length || labels.includes(undefined) ||
      !["Description","Debit","Credit"].every(label=>labels.includes(label))) return null;
  const details = labels.indexOf("Description");
  if (details===0 || details>2 || labels.indexOf("Debit")<details || labels.indexOf("Credit")<details) return null;
  return columns;
}

function asRecord(line, columns, page) {
  const cells = columns.map(()=>[]);
  for (const item of line) {
    let index = 0;
    for (let i=1;i<columns.length;i+=1) {
      const column = columns[i];
      const previous = columns[i-1];
      const boundary = ["Debit","Credit","Balance"].includes(column.label)
        ? (previous.end+column.x)/2 : column.x-4;
      if (item.x<boundary && item.end<=column.end-4) break;
      index=i;
    }
    cells[index].push(item.text);
  }
  const row = Object.fromEntries(columns.map((column,index)=>[column.label,cells[index].join(" ")]));
  if (!dateCell.test(row.Date)) {
    if (line.some(item=>dateCell.test(item.text))) throw new Error("Unrecognised dated row on PDF page "+page+". Use the bank's CSV export.");
    return null;
  }
  if (!row.Description || cells[columns.findIndex(column=>column.label==="Debit")].length>1 ||
      cells[columns.findIndex(column=>column.label==="Credit")].length>1) {
    throw new Error("Ambiguous transaction columns on PDF page "+page+". Use the bank's CSV export.");
  }
  for (const label of ["Debit","Credit"]) {
    if (/^[-–—]$/.test(row[label])) row[label]="";
  }
  return {...row,page};
}

export function parseBankPdfTable(pages,{dateFormat="iso"}={}) {
  const rows = [];
  for (const [index,items] of pages.entries()) {
    let columns = null;
    for (const line of groupText(items)) {
      const header = headerColumns(line);
      if (header) { columns=header; continue; }
      if (!columns) continue;
      const row = asRecord(line,columns,index+1);
      if (row) rows.push(row);
      if (rows.length>5000) throw new Error("PDF cannot contain more than 5,000 transactions.");
    }
    if (!columns) throw new Error("PDF page "+(index+1)+" has no supported transaction table. Use the bank's CSV export.");
  }
  if (!rows.length) throw new Error("No supported text table found. Use a PDF with Date, Description, Debit and Credit columns, or download the CSV from your bank.");
  const headers = ["Date","Description","Debit","Credit","Reference","PDF page"];
  const csv = [headers.join(","),...rows.map(row=>[row.Date,row.Description,row.Debit,row.Credit,row.Reference??"",row.page].map(csvCell).join(","))].join("\n");
  return parseBankStatementImport(csv,{dateFormat});
}

export function matchesPdfStatementBalances({rows,opening,closing}) {
  const cents = value => {
    if (!/^-?\d{1,12}(?:\.\d{1,2})?$/.test(String(value))) return null;
    return Math.round(Number(value)*100);
  };
  const start = cents(opening), end = cents(closing);
  if (start===null || end===null) return false;
  let net = 0;
  for (const {amount,direction} of rows) {
    const minor = cents(amount);
    if (minor===null) return false;
    net += direction==="credit"?minor:-minor;
    if (!Number.isSafeInteger(net)) return false;
  }
  return start+net===end;
}
