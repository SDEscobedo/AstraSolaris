# Close pictures for the onboard camera, step 1 of 2 (docs/launch-pad.md, "Close to the onboard camera"): the side of the
# east booster that faces the camera, from NASA's original.
#
#   blender -b --factory-startup --python bake_close.py -- <work folder>
#
# After read_scene.py, in the same folder. Uses bake_maps.py up to its baking. Writes bake/close.npz.
import os
HERE=os.path.dirname(os.path.abspath(__file__)); exec(compile(open(HERE+'/bake_maps.py').read().split('\nfor s_ in range(3):\n    T_={}')[0],'bake_maps.py','exec'))
PX,BODY,FROM,TO,TOP,LOW,EYE,NEAR=2048,2,math.radians(85),math.radians(205),53.0,2.3,54.2,.3      # also in src/onboard-close.js
way=lambda z: np.log((EYE-z)/NEAR)                    # rows closer together near the camera
v0,v1=way(TOP),way(LOW); rows=300; Z=EYE-NEAR*np.exp(np.linspace(v0,v1,rows)); R=np.interp(Z,*PR[BODY]); K=48
def shell(push):
    v=[(AX[BODY]+(r+push)*math.cos(a),(r+push)*math.sin(a),z) for z,r in zip(Z,R) for a in np.linspace(FROM,TO,K+1)]; f=[];uv=[]
    for i in range(rows-1):
        for j in range(K): q=[(j,i),(j,i+1),(j+1,i+1),(j+1,i)]; f.append([b*(K+1)+a for a,b in q]); uv+=[(a/K,1-b/(rows-1)) for a,b in q]
    me=bpy.data.meshes.new('shell'); me.from_pydata(v,[],f); me.polygons.foreach_set('use_smooth',np.ones(len(f),bool)); l=me.uv_layers.new(name='UV'); l.data.foreach_set('uv',np.array(uv,np.float32).ravel()); o=bpy.data.objects.new('shell',me); sc.collection.objects.link(o); return o
l,c=shell(0),shell(.35); c.hide_render=True; h=HIGH[1]; q=2*PX
a=run(0,l,c,h,'EMIT',q,1,[M_['col']]); d=run(0,l,c,DEC[1][0],'EMIT',q,1,D_[1][0]); k=run(0,l,c,DEC[1][0],'EMIT',q,1,D_[1][1])[:,:,0]>.5
hit=a[:,:,3]>.5; print('hit',hit.mean()); col=np.where(k[:,:,None],.78*np.clip(d[:,:,:3],0,1)**2.2,a[:,:,:3]); w=half(hit[:,:,None].astype(np.float32)); del a,d
out=dict(col=half(col*hit[:,:,None]),hit=w); a=run(0,l,c,h,'NORMAL',q,1,[plain]); out['nor']=half((a[:,:,:3]*2-1)*hit[:,:,None]); del a
out['orm']=run(0,l,c,h,'EMIT',PX,1,[M_['orm']])[:,:,:3]*w; out['ao']=run(0,l,c,h,'AO',1024,128,[plain])[:,:,:1]
np.savez(B+'close.npz',Z=Z,R=R,core=np.array(PR[0]),**{k_:np.asarray(v_).astype(np.float16) for k_,v_ in out.items()})
print('written')
