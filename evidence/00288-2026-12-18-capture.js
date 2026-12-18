import assert from "node:assert/strict";
import { handler } from "./src/docs/methods/insert_table/handler.ts";
import { schema } from "./src/docs/methods/insert_table/schema.ts";
const table = {documentId:"D1", rows:2, columns:3};
for (const address of [{segmentId:"h1",index:0},{segmentId:"f1"},{index:1},{},{segmentId:"f1",index:0},{segmentId:"h1"}]) {
  const docs = {documents:{batchUpdate:async params=>{
    const location = {...address};
    const key = "index" in address ? "location" : "endOfSegmentLocation";
    assert.deepEqual(params,{documentId:"D1",requestBody:{requests:[{insertTable:{[key]:location,rows:2,columns:3}}]}});
    console.log(JSON.stringify(params.requestBody.requests[0]));
    return {data:{documentId:"D1"}};
  }}};
  schema.output.parse(await handler(docs,schema.input.parse({...table,...address})));
}
for (const address of [{index:0},{index:0,segmentId:""},{index:-1},{index:-1,segmentId:"h1"},{index:-1,segmentId:"f1"}]) {
  assert.equal(schema.input.safeParse({...table,...address}).success,false);
  console.log("Rejected",JSON.stringify(address));
}
console.log("tabId in schema:",Object.hasOwn(schema.input.shape,"tabId"));
