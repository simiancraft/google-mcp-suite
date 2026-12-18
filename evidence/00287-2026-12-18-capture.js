import assert from 'node:assert/strict'
const cases = {
 update_document_style:{documentStyle:{marginTop:72,marginBottom:36}},
 delete_header:{headerId:'h1'},delete_footer:{footerId:'f1'},
 replace_image:{imageObjectId:'i1',uri:'https://example.test/i.png'},
 delete_positioned_object:{objectId:'p1'},
 replace_all_text:{containsText:{text:'old',matchCase:true},replaceText:'new'},
 delete_named_range:{namedRangeId:'n1'},
 replace_named_range_content:{namedRangeName:'summary',text:'new'}
}
for(const [method,input] of Object.entries(cases)){
 const root='./src/docs/methods/'+method
 const {schema}=await import(root+'/schema.ts')
 const {handler}=await import(root+'/handler.ts')
 const key=method.replace(/_(.)/g,(_,c)=>c.toUpperCase())
 const multi=!!(input.containsText||input.namedRangeId||input.namedRangeName)
 const field=multi?'tabsCriteria':'tabId'
 const invalid=multi?[null,{},[],{tabIds:[]},{tabIds:['a','']},{tabIds:[1]},{tabIds:'a'}]:[null,'',1,[]]
 const documentId='D1'
 for(const bad of invalid) assert.equal(schema.input.safeParse({documentId,...input,[field]:bad}).success,false)
 const expected=input.documentStyle?{documentStyle:{marginTop:{magnitude:72,unit:'PT'},marginBottom:{magnitude:36,unit:'PT'}},fields:'marginTop,marginBottom'}:input
 for(const selector of [{},multi?{tabsCriteria:{tabIds:['t2','t3']}}:{tabId:'t2'}]){
  const calls=[]
  const client={documents:{batchUpdate:async params=>{calls.push(params);return {data:{documentId,replies:[{}]}}}}}
  schema.output.parse(await handler(client,schema.input.parse({documentId,...input,...selector})))
  assert.deepEqual(calls,[{documentId,requestBody:{requests:[{[key]:{...expected,...selector}}]}}])
  console.log(JSON.stringify(calls[0]))
 }
 console.log(method,invalid.length,'malformed selectors rejected')
}
