// Builds app/models/glTF/iss_igoal_nasa.glb from NASA's model of the ISS (issue #211, docs/station.md).
//
//   node build-station-model.mjs <NASA's GLB> <output.glb>
//
// Not part of the build or the tests: it needs packages that the site does not use. Copy it to an
// empty folder with src/station-parts.mjs and install them there: npm i @gltf-transform/core@4 @gltf-transform/extensions@4
// @gltf-transform/functions@4 draco3dgltf meshoptimizer@1.2.0 sharp
// It puts the model in meters, drops handrails and loose parts smaller than 1.5 m (detail nodes) or
// 0.2 m (the rest), keeps the joints of the solar arrays as nodes, simplifies within 5 cm, and stores 512-pixel WebP textures and meshopt buffers.
import {NodeIO} from '@gltf-transform/core'; import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {dedup,prune,weld,flatten,join,textureCompress,compactPrimitive,quantize,meshopt,reorder,unpartition} from '@gltf-transform/functions';
import {PARTS,NODE_NAMES} from './station-parts.mjs';
import draco3d from 'draco3dgltf'; import {MeshoptSimplifier as S,MeshoptEncoder} from 'meshoptimizer'; import sharp from 'sharp';
const [,,src,out,SMALL='1.5',ERR='0.05',tex='512',FLAGS='Prune,Permissive']=process.argv;
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'draco3d.decoder':await draco3d.createDecoderModule(),'meshopt.encoder':MeshoptEncoder});
const doc=await io.read(src),root=doc.getRoot(); for(const e of root.listExtensionsUsed())if(/draco/.test(e.extensionName))e.dispose();
const tris=()=>{let t=0;for(const n of root.listNodes())if(n.getMesh())for(const p of n.getMesh().listPrimitives())t+=p.getIndices().getCount()/3;return t};
root.listNodes().find(n=>n.getName()==='SSREF_IGOAL').setScale([.0254,.0254,.0254]); console.log('start',tris());
for(const n of root.listNodes())if(n.getMesh()&&/handrail|strella/i.test(n.getName()))n.setMesh(null); console.log('no handrails',tris());
// The parts that turn (docs/station.md): each side's outer truss, and on it the wings, by their nodes in NASA's file.
const WING=/^[PS][46]_(?:Array_)?(\d[AB])(?:_Array)?$/,partOf=new Map(),hinge=new Map(),hingePart={},radiatorHinges=new Map();
for(const n of root.listNodes())if(/^(PORT|STBD)_TRRJ_GAMMA_ROT$/.test(n.getName()))radiatorHinges.set(n.getName().startsWith("PORT")?"P":"S",n.getWorldTranslation());
const tag=(n,side,wing,part)=>{const own=NODE_NAMES[n.getName()]||n.getName();if(PARTS[own]&&!/^WING/.test(own))part=own;if(/^(PORT|STBD)_ALPHA_ROT$/.test(n.getName()))side=n.getName().slice(0,4);const w=WING.exec(n.getName());
 if(w){wing=w[1];hinge.set(wing,{side,at:n.getWorldTranslation()});hingePart[wing]=part}partOf.set(n,{side,wing,part});n.listChildren().forEach(c=>tag(c,side,wing,part))};
root.listScenes()[0].listChildren().forEach(n=>tag(n));
if(hinge.size!==8)throw Error('8 wings expected, found '+[...hinge.keys()]);
await doc.transform(prune({keepAttributes:false}),dedup(),flatten()); await S.ready; await MeshoptEncoder.ready;
S.useExperimentalFeatures=true;
// Pieces of one mesh that opened or folded at another date: Zarya's arrays and the outer radiators of S1 and P1.
// NASA's file maps the large radiators of S1 and P1 onto its solar cells, as metal, and the
// texture of the four small ones below P4, S4, P6 and S6 is white but metal too. All have the white coating
// Z-93, which absorbs 0.14 of sunlight (https://ntrs.nasa.gov/api/citations/20080031037/downloads/20080031037.pdf).
const white=doc.createMaterial('Radiator').setBaseColorFactor([.86,.86,.86,1]).setMetallicFactor(0).setRoughnessFactor(.8);
const piece=(name,T)=>{const c=[0,1,2].map(k=>(T[0][k]+T[1][k]+T[2][k])/3),z=Math.abs(c[2]);
 if(name==='Zarya_FGB')return T.every(v=>Math.abs(v[2])>2.15&&v[1]<6.5&&v[0]<-13&&v[0]>-17.1)?'Zarya_Array_'+(c[2]>0?'Port':'Stbd'):null;
 if(/^Truss_/.test(name))return T.every(v=>v[1]>2.5&&Math.abs(v[0])<3)&&Math.hypot(T[1][1]-T[0][1],T[1][2]-T[0][2])+Math.hypot(T[2][1]-T[0][1],T[2][2]-T[0][2])>1.5?'panel':null;
 const r=/^([PS]1)_Radiator/.exec(name);return r&&c[0]<-1.9?(z<12.8||z>16.53?r[1]+'_Radiator_Outer':'panel'):null};
for(const n of root.listNodes()){if(!n.getMesh()||!/^(Zarya_FGB$|[PS]1_Radiator|Truss_[PS][46]$)/.test(n.getName()))continue;const M=n.getWorldMatrix(),own=n.getMesh().clone(),made=new Map();n.setMesh(own);
 for(const p of own.listPrimitives()){const q=p.clone();own.removePrimitive(p);own.addPrimitive(q);const I=q.getIndices().getArray(),a=q.getAttribute('POSITION'),e=[0,0,0],to=new Map([[null,[]]]);
  const at=i=>{a.getElement(i,e);return [0,1,2].map(k=>M[k]*e[0]+M[4+k]*e[1]+M[8+k]*e[2]+M[12+k])};
  for(let t=0;t<I.length;t+=3){const k=piece(n.getName(),[at(I[t]),at(I[t+1]),at(I[t+2])]);if(!to.has(k))to.set(k,[]);to.get(k).push(I[t],I[t+1],I[t+2])}
  const idx=l=>doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(l)).setBuffer(root.listBuffers()[0]);
  for(const [k,l] of to){if(!k||!l.length)continue;if(k==='panel'){own.addPrimitive(q.clone().setIndices(idx(l)).setMaterial(white));continue}let g=made.get(k);if(!g){g=doc.createNode(k).setMatrix(n.getMatrix()).setMesh(doc.createMesh(k));made.set(k,g);root.listScenes()[0].addChild(g);partOf.set(g,{part:k})}const c=q.clone().setIndices(idx(l));if(/Radiator/.test(k))c.setMaterial(white);g.getMesh().addPrimitive(c)}
  if(to.get(null).length)q.setIndices(idx(to.get(null)));else own.removePrimitive(q)}
 console.log('split',n.getName(),[...made.keys()].join())}
let small=0; const done=new Set();
for(const n of root.listNodes()){const m=n.getMesh();if(!m||done.has(m))continue;done.add(m);const s=Math.max(...n.getWorldScale().map(Math.abs));
const lim=/array|irosa_deployed/i.test(n.getName())&&!/detail/i.test(n.getName())?0:/SM_Details_(Ikarus|RS35|MANT)/.test(n.getName())?.2:/detail|misc|_kit|payload|gitai|stp-|connector/i.test(n.getName())?+SMALL:+(process.env.BASE||0.2);
 for(const p of m.listPrimitives()){const pos=p.getAttribute('POSITION'),P=new Float32Array(pos.getCount()*3),e=[0,0,0];for(let i=0;i<pos.getCount();i++){pos.getElement(i,e);P.set(e,3*i)}
  let I=new Uint32Array(p.getIndices().getArray()); const N=pos.getCount();
  const key=new Map(),rep=new Uint32Array(N);for(let i=0;i<N;i++){const k=P[3*i]+','+P[3*i+1]+','+P[3*i+2];if(!key.has(k))key.set(k,i);rep[i]=key.get(k)}
  const par=Uint32Array.from({length:N},(_,i)=>i),f=i=>{while(par[i]!==i){par[i]=par[par[i]];i=par[i]}return i};
  for(let t=0;t<I.length;t+=3){const a=f(rep[I[t]]),b=f(rep[I[t+1]]);par[a]=b;par[f(rep[I[t+2]])]=f(b)}
  const box=new Map();for(let i=0;i<N;i++){const r=f(rep[i]);let b=box.get(r);if(!b)box.set(r,b=[1e9,1e9,1e9,-1e9,-1e9,-1e9]);for(let k=0;k<3;k++){b[k]=Math.min(b[k],P[3*i+k]);b[3+k]=Math.max(b[3+k],P[3*i+k])}}
  const keep=[];for(let t=0;t<I.length;t+=3){const b=box.get(f(rep[I[t]]));if(s*Math.hypot(b[3]-b[0],b[4]-b[1],b[5]-b[2])>=lim)keep.push(I[t],I[t+1],I[t+2]);else small++}
  if(!keep.length){p.dispose();continue}
  const uv=p.getAttribute('TEXCOORD_0'),nor=p.getAttribute('NORMAL'),st=(uv?2:0)+(nor?3:0),A=new Float32Array(N*st);
  for(let i=0;i<N;i++){let o=i*st;if(nor){nor.getElement(i,e);A.set(e,o);o+=3}if(uv){const u=[0,0];uv.getElement(i,u);A.set(u,o)}}
  const w=[...(nor?[.3,.3,.3]:[]),...(uv?[1,1]:[])];
  if(uv){const base=new Map();for(const i of new Set(keep)){const u=A[i*st+st-2],v=A[i*st+st-1],r=f(rep[i]);let b=base.get(r);if(!b)base.set(r,b=[1e9,1e9]);b[0]=Math.min(b[0],u);b[1]=Math.min(b[1],v)}
   const U=new Float32Array(N*2);for(let i=0;i<N;i++){const b=base.get(f(rep[i]))||[0,0];for(let k=0;k<2;k++)U[2*i+k]=Math.round((A[i*st+st-2+k]-Math.floor(b[k]+1e-4))*4096)/4096}
   p.setAttribute('TEXCOORD_0',doc.createAccessor().setType('VEC2').setArray(U).setBuffer(root.listBuffers()[0]))}
  const thin=/array|irosa/i.test(n.getName())&&!/detail|kit/i.test(n.getName());
  let R=Uint32Array.from(keep);if(!thin)[R]=S.simplifyWithAttributes(R,P,3,A,st,w,null,0,+ERR/s,['ErrorAbsolute',...(FLAGS?FLAGS.split(','):[])]);
  if(process.env.LOG)console.log('N',n.getName(),keep.length/3,R.length/3);
  if(!R.length){p.dispose();continue}
  p.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(R)).setBuffer(root.listBuffers()[0])); compactPrimitive(p);
 } if(!m.listPrimitives().length)n.setMesh(null)}
console.log('small dropped',small,'now',tris());
for(const m of root.listMaterials())m.setDoubleSided(false);
// Blended materials without any transparent texel are opaque.
for(const m of root.listMaterials())if(m.getAlphaMode()==='BLEND'){const t=m.getBaseColorTexture();let min=255;if(t){const st=await sharp(t.getImage()).stats();min=st.channels.length>3?st.channels[3].min:255}
 console.log('blend',m.getName(),m.getBaseColorFactor()[3],'min alpha',min);if(m.getBaseColorFactor()[3]>.98)m.setAlphaMode(min<250?'MASK':'OPAQUE')}
// One node for each part of src/station-parts.mjs, so that it can be hidden or moved; those of the outer trusses hang from their joint.
const alpha={},wings={},groups=new Map();
const group=(wing,side,part)=>{const up=wing?wings[wing]:side?alpha[side]:null;if(!part)return up;let g=groups.get(part);
 if(!g){g=doc.createNode('PART_'+part);groups.set(part,g);if(up)up.addChild(g);else root.listScenes()[0].addChild(g)}return g};
for(const side of ['PORT','STBD']){alpha[side]=doc.createNode('ALPHA_'+side);root.listScenes()[0].addChild(alpha[side])}
for(const [w,{side,at}] of hinge){wings[w]=doc.createNode('WING_'+w).setTranslation(at);group(null,side,hingePart[w]).addChild(wings[w])}
for(const [n,{side,wing,part}] of partOf){if(n.isDisposed()||!n.getMesh())continue; if(!part)throw Error('no part: '+n.getName());
 if(wing){const at=hinge.get(wing).at;n.setTranslation(n.getTranslation().map((x,i)=>x-at[i]))}
 const parent=group(wing,side,/^IROSA/.test(part)||!wing?part:null);
 const radiator=/^([PS])1_Radiator/.exec(n.getName());
 if(!radiator){parent.addChild(n);continue}
 const at=radiatorHinges.get(radiator[1]),name='TRRJ_'+radiator[1]+'_'+part;
 let joint=parent.listChildren().find(c=>c.getName()===name);
 if(!joint){joint=doc.createNode(name).setTranslation(at);parent.addChild(joint)}
 n.setTranslation(n.getTranslation().map((x,i)=>x-at[i]));
 joint.addChild(n)}
await doc.transform(prune(),dedup(),join(),weld(),prune(),textureCompress({encoder:sharp,targetFormat:'webp',resize:[+tex,+tex],quality:78}));
await doc.transform(meshopt({encoder:MeshoptEncoder,level:'high',quantizePosition:16,quantizeNormal:8,quantizeTexcoord:12}));
console.log('final',tris(),'meshes',root.listMeshes().length,'images',root.listTextures().length,root.listTextures().map(t=>t.getImage().length).reduce((a,b)=>a+b,0)/1e6);
await io.write(out,doc);
