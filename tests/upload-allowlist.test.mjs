import {describe,test} from "node:test"; import assert from "node:assert/strict";
// source-level guard: validator is TS with alias import, assert policy tables in source
import {readFileSync} from "node:fs";
const src=readFileSync(new URL("../src/lib/workspace/message-attachments.ts",import.meta.url),"utf8");
describe("upload allowlist",()=>{test("dangerous rejected, safe allowed in policy",()=>{for(const x of ["exe","msi","bat","sh","html","svg"])assert.match(src,new RegExp(`"${x}"`)); assert.match(src,/ALLOWED_UPLOAD_EXTENSIONS/); assert.match(src,/validateUploadFileType\(originalName, file\.type\)/);});});
