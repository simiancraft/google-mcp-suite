// Run with bun from the repository root. All HTTP responses are synthetic.
import assert from "node:assert/strict"
import {docs} from "@googleapis/docs"
import {service} from "../src/docs/service.ts"
const op = service.operations.update_named_style
const base = {documentId:"D1", namedStyleType:"HEADING_2"}
const textStyle={bold:false}, paragraphStyle={spaceAbove:0}
const pt={magnitude:0,unit:"PT"}
const initial={textStyle:{bold:true,italic:true},paragraphStyle:{spaceAbove:{magnitude:9,unit:"PT"},keepWithNext:true}}
console.log("Each tab starts with",JSON.stringify(initial))
for(const [changes,tab,fields] of [
 [{textStyle},"first","namedStyleType,textStyle,textStyle.bold"],
 [{paragraphStyle},"second","namedStyleType,paragraphStyle,paragraphStyle.spaceAbove"],
 [{textStyle,paragraphStyle},"second","namedStyleType,textStyle,textStyle.bold,paragraphStyle,paragraphStyle.spaceAbove"]
] as const){
 const address=tab==="first"?{}:{tabId:tab}
 const state={first:structuredClone(initial),second:structuredClone(initial)}
 const expected=structuredClone(state)
 const style={namedStyleType:"HEADING_2"}
 if("textStyle" in changes){expected[tab].textStyle.bold=false; Object.assign(style,{textStyle})}
 if("paragraphStyle" in changes){expected[tab].paragraphStyle.spaceAbove=pt; Object.assign(style,{paragraphStyle:{spaceAbove:pt}})}
 let count=0
 const client=docs({version:"v1",fetchImplementation:async(url,opts)=>{
   count++
   assert.equal(String(url),"https://docs.googleapis.com/v1/documents/D1:batchUpdate")
   assert.equal(opts.method,"POST")
   const body=JSON.parse(opts.body)
   console.log(opts.method,String(url),JSON.stringify(body))
   assert.deepEqual(body,{requests:[{updateNamedStyle:{...address,namedStyle:style,fields}}]})
   const u=body.requests[0].updateNamedStyle
   // Model only the supplied leaf edits, after checking the full mask above.
   for(const path of u.fields.split(",")){
     const [group,key]=path.split(".")
     if(key)state[u.tabId??"first"][group][key]=u.namedStyle[group][key]
   }
   return Response.json({documentId:"D1",writeControl:{requiredRevisionId:"rev-4"}})
 }})
 const receipt=op.schema.output.parse(await op.handler(client,op.schema.input.parse({...base,...address,...changes})))
 assert.equal(count,1)
 assert.deepEqual(receipt,{documentId:"D1",revisionId:"rev-4"})
 assert.deepEqual(state,expected)
 console.log(JSON.stringify({receipt,fixture:state}))
}
