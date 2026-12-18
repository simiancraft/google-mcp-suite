import assert from 'node:assert/strict';
const documentId = 'D1';
for (const [op, input] of [
  ['updateDocumentStyle',{documentStyle:{pageNumberStart:3}}],
  ['deleteHeader',{headerId:'H'}],
  ['deleteFooter',{footerId:'F'}],
  ['replaceImage',{imageObjectId:'I',uri:'https://example.org/image.png'}],
  ['deletePositionedObject',{objectId:'O'}],
  ['replaceAllText',{containsText:{text:'old',matchCase:true},replaceText:'new'}],
  ['deleteNamedRange',{name:'summary'}],
  ['deleteNamedRange',{namedRangeId:'nr-1'}],
  ['replaceNamedRangeContent',{namedRangeName:'summary',text:'new'}],
  ['replaceNamedRangeContent',{namedRangeId:'nr-1',text:'new'}]
]) {
  const dir = process.cwd()+'/src/docs/methods/'+op.replace(/[A-Z]/g,c=>'_'+c.toLowerCase());
  const {schema} = await import(dir+'/schema.ts');
  const {handler} = await import(dir+'/handler.ts');
  const multi = /NamedRange|AllText/.test(op);
  const key = multi ? 'tabsCriteria' : 'tabId';
  const bad = multi ? [{},{tabIds:[]},{tabIds:['']},{tabIds:'t.1'},{tabIds:['t.1'],extra:true}] : ['',1];
  for (const value of bad) assert.equal(schema.input.safeParse({documentId,...input,[key]:value}).success,false);
  console.log(op, 'rejected',JSON.stringify(bad));
  for (const target of [{}, multi ? {tabsCriteria:{tabIds:['t.1','t.2']}} : {tabId:'t.1'}]) {
    const calls = [];
    const docs = {documents:{batchUpdate:async params=>{calls.push(params);return {data:{documentId}}}}};
    const expected = {...input,...target};
    if (op==='updateDocumentStyle') expected.fields='pageNumberStart';
    schema.output.parse(await handler(docs,schema.input.parse({documentId,...input,...target})));
    assert.deepStrictEqual(calls,[{documentId,requestBody:{requests:[{[op]:expected}]}}]);
    console.log(JSON.stringify(calls[0]));
  }
}
