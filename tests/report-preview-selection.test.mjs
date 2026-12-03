import assert from 'node:assert/strict';
import test from 'node:test';
import ts from 'typescript';
import * as jsx from 'react/jsx-runtime';
import {read} from './support/assessment-fixture.mjs';

test('closing, changing filters and retrying a report invalidate its previous preview', async () => {
  const reports=['First','Second'].map(title=>({key:title,category:'Academics',title,description:'',icon:''}));
  const slots=[],state={index:0}, pending=[];
  const hooks={
    useState(initial){const i=state.index++;if(!(i in slots))slots[i]=initial;
      return [slots[i],value=>{slots[i]=value;}];},
    useRef(initial){const i=state.index++;return slots[i]??=( {current:initial} );},
    useEffect(){},useMemo(fn){return fn();},
  };
  const exports={};
  const source=ts.transpile(read('app/ReportsPanel.tsx'),{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX});
  new Function('require','exports','fetch',source)(module=>module==='react'?hooks:jsx,exports,
    (_,options)=>new Promise((resolve,reject)=>pending.push({resolve,reject,signal:options.signal})));
  function render(){
    state.index=0;
    const nodes=[];
    function visit(node){if(Array.isArray(node)){node.forEach(visit);return;}if(!node?.props)return;nodes.push(node);visit(node.props.children);}
    visit(exports.default());return nodes;
  }
  render();slots[0]={reports,campuses:[],canExport:true};
  const find=predicate=>{const node=render().find(predicate);assert.ok(node);return node.props;};
  const clickReport=key=>find(n=>n.type==='button'&&n.key===key).onClick();
  const run=()=>find(n=>n.type==='button'&&n.props.children==='Run report').onClick();
  const exportVisible=()=>render().some(n=>n.type==='a'&&n.props.children==='Download CSV');
  clickReport('First');const first=run();
  find(n=>n.props['aria-label']==='Close report').onClick();
  clickReport('Second');
  pending[0].resolve(Response.json({rows:[{}],columns:[]}));await first;
  assert.equal(pending[0].signal.aborted,true);assert.equal(exportVisible(),false);
  const second=run();pending[1].resolve(Response.json({rows:[{}],columns:[]}));await second;assert.equal(exportVisible(),true);
  find(n=>n.type==='select').onChange({target:{value:'new-campus'}});assert.equal(exportVisible(),false);
  const failed=run();pending[2].reject(Error('Report service unavailable'));await failed;
  assert.equal(find(n=>n.props.role==='alert').children,'Report service unavailable');
  assert.equal(find(n=>n.type==='button'&&n.props.children==='Run report').disabled,false);
});
