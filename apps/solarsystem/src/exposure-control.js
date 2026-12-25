// Automatic and manual exposure of the model's camera (issue #217). The automatic one is that of daylight on
// the bodies in view (dayExposure() in src/photometry.mjs), reached smoothly; faint light is for the manual one.
import * as THREE from 'three';
import { BODY_ALBEDO } from './body-albedo.mjs';
import { exposureUniform } from './camera-exposure.js';
import { dayExposure, toEV, fromEV, EV_LIMITS, DAY_TARGET } from './photometry.mjs';

const SECONDS = 0.4;             // time constant of the change, in stops
const LOOKUP_MS = 1000;

/**
 * @param {number} unitsPerAu
 */
export function createExposure(scene, camera, unitsPerAu) {
    const found = {}, at = new THREE.Vector3(), forward = new THREE.Vector3();
    let auto = true, ev = toEV(1), looked = -Infinity, started = false;

    const shown = (object) => { for (let o = object; o; o = o.parent) if (!o.visible) return false; return true; };

    function measure(now) {
        if (now - looked > LOOKUP_MS) {
            looked = now;
            Object.keys(BODY_ALBEDO).concat('Sun', 'ISS').forEach(function (name) { if (!found[name]) found[name] = scene.getObjectByName(name); });
        }
        const bodies = [];
        Object.keys(found).forEach(function (name) {
            const object = found[name];
            if (!object || !object.UserData || !shown(object)) return;
            at.setFromMatrixPosition(object.matrixWorld);
            // The space station counts like Earth, whose daylight it shares: alone in view it keeps that exposure.
            // The Sun is at the scene's origin. Itself it is shown at the exposure of daylight
            // where the camera is, at most that at Earth: near it, its glare does not fill the picture.
            const isSun = name === 'Sun', sun = isSun ? Math.min(1, camera.position.length() / unitsPerAu) : at.length() / unitsPerAu;
            at.sub(camera.position).divideScalar(unitsPerAu);
            bodies.push({ r: at.toArray(), radius: object.UserData.Radius / unitsPerAu, sun: sun, reflectance: isSun ? DAY_TARGET : (name === 'Moon' ? 1 : 1.5) * BODY_ALBEDO[name === 'ISS' ? 'Earth' : name].albedo });
        });
        const tanY = Math.tan(camera.fov * Math.PI / 360) / camera.zoom;
        const exposure = dayExposure({ forward: camera.getWorldDirection(forward).toArray(), angle: Math.atan(tanY * Math.hypot(1, camera.aspect)) }, bodies);
        return exposure === null ? null : toEV(exposure);
    }

    const inside = (value) => Math.min(EV_LIMITS[1], Math.max(EV_LIMITS[0], value));
    return {
        /** Once a frame, after the bodies are placed. */
        update(seconds, now, ready) {
            if (auto) {
                const wanted = measure(now);
                if (wanted !== null) ev += (inside(wanted) - ev) * (started ? 1 - Math.exp(-seconds / SECONDS) : 1);
                if (ready) started = true;
            }
            exposureUniform.value = fromEV(ev);
        },
        get auto() { return auto; },
        get ev() { return ev; },
        setAuto() { auto = true; },
        lock() { auto = false; },
        set(value) { auto = false; ev = inside(value); }
    };
}
