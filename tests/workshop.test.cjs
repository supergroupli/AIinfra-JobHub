"use strict";
const {test} = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const map = require("../web/map/map.js");
const weekly = require("../web/weekly/weekly.js");
const talent = require("../web/talent/talent-model.js");
const {cases} = require("../web/cases/cases.json");
const {projects} = require("../web/projects/projects.json");
const courseDir = path.resolve(__dirname,"../content/courses");
const courses = fs.readdirSync(courseDir).filter(f=>f.endsWith(".json")).map(f=>require(path.join(courseDir,f)));

test("all courses appear once, lead to a real project and have no cyclic recommendations",()=>{
  const ids = courses.map(c=>c.id).sort();
  assert.deepEqual(map.lanes.flatMap(row=>row[2]).sort(),ids);
  assert.deepEqual(Object.keys(map.nodes).sort(),ids);
  function visit(id,seen) {
    assert(!seen.includes(id));
    const [,project,parents] = map.nodes[id];
    assert(projects.some(p=>p.id===project));
    parents.forEach(parent=>visit(parent,[...seen,id]));
  }
  ids.forEach(id=>visit(id,[]));
});
test("progress ignores unknown lessons and skips to the first gap",()=>{
  const course = courses.find(c=>c.id==="vllm");
  const r = map.progress(course,new Set(["vllm:1","vllm:3","vllm:120","sglang:2"]));
  assert.equal(r.done,2);
  assert.equal(r.next.day,2);
  assert.equal(map.progress(course,new Set(course.steps.map(s=>"vllm:"+s.day))).next,null);
});
test("weekly rotation is stable across Sunday, wraps after nine weeks and supports past dates",()=>{
  const start = Date.parse("2026-12-14T00:00:00Z");
  const w = 7*86400000;
  const at = delta => weekly.schedule(cases,start+delta);
  assert.equal(at(-1).current.id,cases.at(-1).id);
  assert.equal(at(w-1).current.id,cases[0].id);
  assert.equal(at(w).start,at(0).next);
  assert.equal(at(cases.length*w).current.id,cases[0].id);
  assert.equal(new Set(cases.map((_,i)=>at(i*w).current.id)).size,cases.length);
});
test("report checker distinguishes different input, provenance, invalid types and changed nested results",()=>{
  const ref = {input_sha256:"a",result:{load:1,history:[{ok:true,value:5.5}]}};
  const report = {case:"demo",evidence:"synthetic-cpu-analysis",...ref};
  const check = patch=>weekly.check({...report,...patch},"demo",ref);
  assert.equal(check({}),"match");
  assert.equal(check({input_sha256:"b"}),"input");
  assert.equal(check({case:"not-demo"}),"case");
  assert.equal(check({evidence:"measured"}),"evidence");
  assert.equal(check({result:{...ref.result,load:"1"}}),"result.load");
  assert.equal(check({result:{...ref.result,history:[]}}),"result.history");
  assert.equal(check({result:{load:1,history:[{ok:true,value:2}]}}),"result.history.0.value");
});
test("job matching orders only consenting, current profiles by distinct skill overlap",()=>{
  const today = "2026-12-20";
  const job = {id:"test",status:"approved",consent:true,updatedAt:"2026-12-01",expiresAt:today,tags:["vLLM","Serving","Serving"]};
  const person = {name:"Example",portfolio:"https://example.org/project",source:"https://example.org/profile",...job};
  const people = [{...person,id:"first",tags:["vLLM"]},{...person,id:"both"},{...person,id:"other",tags:["NCCL"]},
                  {...person,id:"expired",expiresAt:"2026-12-19"},{...person,id:"private",consent:false}];
  const {matches} = talent.matchJob(people,[job],"test",today);
  assert.deepEqual(matches.map(m=>m.person.id),["both","first"]);
  assert.deepEqual(matches[0].shared,["vLLM","Serving"]);
  for (const change of [{status:"pending"},{consent:false},{expiresAt:"2026-12-19"},{updatedAt:"2027-01-01"}]) {
    const item = {...job,...change};
    assert.equal(talent.matchJob(people,[item],"test",today),null);
    assert.deepEqual(map.relatedJobs([item],["Serving"],today),[]);
  }
  assert.deepEqual(map.relatedJobs([job],["Serving"],today),[job]);
  assert.deepEqual(map.relatedJobs([job],["Kubernetes"],today),[]);
});
