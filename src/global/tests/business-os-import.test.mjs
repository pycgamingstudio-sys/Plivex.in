import test from "node:test";
import assert from "node:assert/strict";
import {parseCsv,suggestMapping} from "../../components/workspace/imports/file.mjs";
test("mapped exports handle commas, newlines and doubled quotes",()=>{
 assert.deepEqual(parseCsv('Name,Address\r\n"Amina ""A""","Street 1, Dubai\nUAE"'),[["Name","Address"],['Amina "A"',"Street 1, Dubai\nUAE"]]);
 assert.deepEqual(suggestMapping(["Contact Name","Email Address","other"],["name","email"]),{0:"name",1:"email"});
 assert.throws(()=>parseCsv('"bad'),/unclosed/);
});
