"""Measured disk spectra of the four moons, and color: reflectance x sunlight x CIE 1931 observer ->
linear sRGB with the Sun as white (the model's convention, scripts/verify-atmosphere.mjs).

Spectra: Madden & Kaltenegger (2018), Zenodo doi:10.5281/zenodo.3930987 (CC BY 4.0), after
Fanale et al. 1974 (Io) and Spencer 1999 (Europa trailing, Ganymede and Callisto leading side).
Observer and sunlight: the tables the model already holds (test/fixtures, Bruneton 2017; CIE 1931 2 deg)."""
import json,numpy as np,os
HERE=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
_f=json.load(open(f'{HERE}/work/bruneton.json'))
L=np.arange(380.,781.,10)
_c=np.array(_f['cie1931']).reshape(-1,4); CMF=np.array([[np.interp(l,_c[:,0],_c[:,k]) for l in L] for k in (1,2,3)])
SUN=np.interp(L,360+10*np.arange(len(_f['solarIrradiance'])),_f['solarIrradiance'])
M=np.array(_f['xyzToSrgb']).reshape(3,3)
_w=M@(CMF@SUN); WEIGHT=(M@(CMF*SUN))/_w[:,None]           # linear rgb = WEIGHT @ reflectance; a gray r gives (r,r,r)
Y=np.array([.2126,.7152,.0722])
FILES={'Io':'Io_Fanale1974','Europa':'Europa_Spencer1999trailing','Ganymede':'Ganymede_Spencer1999leading','Callisto':'Callisto_Spencer1999leading'}
FACE_E={'Io':None,'Europa':90.,'Ganymede':-90.,'Callisto':-90.}  # east longitude of the measured face's centre
def disk(moon,l=None):
    d=np.loadtxt(f'{HERE}/dl/zenodo/CatalogofSolarSystemObjects/Albedos/{FILES[moon]}_Albedo.txt'); return np.interp(L if l is None else l,d[:,0]*1000,d[:,1])
def color(refl): return WEIGHT@refl
srgb=lambda x:np.where(x<=.0031308,12.92*x,1.055*np.maximum(x,1e-9)**(1/2.4)-.055)
if __name__=='__main__':
    for m in FILES:
        c=color(disk(m)); b,v,r=(disk(m,np.array([x]))[0] for x in (440.,550.,640.)); print(m,'linear rgb',c.round(4),'Y',(Y@c).round(3),'rgb/Y',(c/(Y@c)).round(3),'B-V excess over Sun',round(-2.5*np.log10(b/v),3),'V-R excess',round(-2.5*np.log10(v/r),3))
