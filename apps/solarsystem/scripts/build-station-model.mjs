// Builds app/models/glTF/iss_igoal_nasa.glb from NASA's model of the ISS (issue #211, docs/station.md).
//
//   node build-station-model.mjs <NASA's GLB> <output.glb>
//
// Not part of the build or the tests: it needs packages that the site does not use. Copy it to an
// empty folder and install them there: npm i @gltf-transform/core@4 @gltf-transform/extensions@4
// @gltf-transform/functions@4 draco3dgltf meshoptimizer@1.2.0 sharp
// It puts the model in meters, drops handrails and loose parts smaller than 1.5 m (detail nodes) or
// 0.2 m (the rest), keeps the joints of the solar arrays as nodes, simplifies within 5 cm, and stores 512-pixel WebP textures and meshopt buffers.
import {NodeIO} from '@gltf-transform/core'; import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {dedup,prune,weld,flatten,join,textureCompress,compactPrimitive,quantize,meshopt,reorder,unpartition} from '@gltf-transform/functions';
import draco3d from 'draco3dgltf'; import {MeshoptSimplifier as S,MeshoptEncoder} from 'meshoptimizer'; import sharp from 'sharp';
const [,,src,out,SMALL='1.5',ERR='0.05',tex='512',FLAGS='Prune,Permissive']=process.argv;
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'draco3d.decoder':await draco3d.createDecoderModule(),'meshopt.encoder':MeshoptEncoder});
const doc=await io.read(src),root=doc.getRoot(); for(const e of root.listExtensionsUsed())if(/draco/.test(e.extensionName))e.dispose();
const tris=()=>{let t=0;for(const n of root.listNodes())if(n.getMesh())for(const p of n.getMesh().listPrimitives())t+=p.getIndices().getCount()/3;return t};
root.listNodes().find(n=>n.getName()==='SSREF_IGOAL').setScale([.0254,.0254,.0254]); console.log('start',tris());
for(const n of root.listNodes())if(n.getMesh()&&/handrail|strella/i.test(n.getName()))n.setMesh(null); console.log('no handrails',tris());
// The parts that turn (docs/station.md): each side's outer truss, and on it the wings, by their nodes in NASA's file.
const WING=/^[PS][46]_(?:Array_)?(\d[AB])(?:_Array)?$/,partOf=new Map(),hinge=new Map();
const tag=(n,side,wing)=>{if(/^(PORT|STBD)_ALPHA_ROT$/.test(n.getName()))side=n.getName().slice(0,4);const w=WING.exec(n.getName());
 if(w){wing=w[1];hinge.set(wing,{side,at:n.getWorldTranslation()})}if(side)partOf.set(n,{side,wing});n.listChildren().forEach(c=>tag(c,side,wing))};
root.listScenes()[0].listChildren().forEach(n=>tag(n));
if(hinge.size!==8)throw Error('8 wings expected, found '+[...hinge.keys()]);
await doc.transform(prune({keepAttributes:false}),dedup(),flatten()); await S.ready; await MeshoptEncoder.ready;
S.useExperimentalFeatures=true;
let small=0; const done=new Set();
for(const n of root.listNodes()){const m=n.getMesh();if(!m||done.has(m))continue;done.add(m);const s=Math.max(...n.getWorldScale().map(Math.abs));
const lim=/array|irosa_deployed/i.test(n.getName())&&!/detail/i.test(n.getName())?0:/detail|misc|_kit|payload|gitai|stp-|connector/i.test(n.getName())?+SMALL:+(process.env.BASE||0.2);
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
const alpha={},wings={};
for(const side of ['PORT','STBD']){alpha[side]=doc.createNode('ALPHA_'+side);root.listScenes()[0].addChild(alpha[side])}
for(const [w,{side,at}] of hinge){wings[w]=doc.createNode('WING_'+w).setTranslation(at);alpha[side].addChild(wings[w])}
for(const [n,{side,wing}] of partOf){if(n.isDisposed()||!n.getMesh())continue;
 if(wing){const at=hinge.get(wing).at;n.setTranslation(n.getTranslation().map((x,i)=>x-at[i]));wings[wing].addChild(n)}else alpha[side].addChild(n)}
await doc.transform(prune(),dedup(),join(),weld(),prune(),textureCompress({encoder:sharp,targetFormat:'webp',resize:[+tex,+tex],quality:78}));
await doc.transform(meshopt({encoder:MeshoptEncoder,level:'high',quantizePosition:16,quantizeNormal:8,quantizeTexcoord:12}));
console.log('final',tris(),'meshes',root.listMeshes().length,'images',root.listTextures().length,root.listTextures().map(t=>t.getImage().length).reduce((a,b)=>a+b,0)/1e6);
await io.write(out,doc);
