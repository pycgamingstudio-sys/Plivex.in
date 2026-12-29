import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const source = readFileSync(new URL('../../components/dashboard/ReportsTab.jsx',import.meta.url),'utf8')
test('only India workspaces build and show GSTR-1 in Reports',()=>{
  assert.ok(source.includes('isIndia = user?.country_code === "IN"'))
  assert.ok(source.includes('gstr1Draft = isIndia ? buildGstr1Draft'))
  assert.ok(source.includes('{gstr1Draft && <section'))
  assert.ok(source.includes('canAccess("gstr1") ? doGstr1Export'))
})
test('books CSV uses books permission independently of India tax access',()=>{
  const books = source.split('Export your books')[1]
  assert.ok(books.includes('canAccess("books") ? doExport'))
  assert.ok(books.includes('disabled={!hasBookRows}'))
  assert.doesNotMatch(books,/gstr1|GSTR-1/)
})
