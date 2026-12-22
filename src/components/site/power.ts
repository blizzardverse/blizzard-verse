/**
 * How much the device can take. Decided once by a tiny inline script (POWER_SCRIPT) before the
 * first paint, so weak phones never start the heavier effects at all.
 */
export const POWER_SCRIPT = `(function(){var n=navigator,c=n.connection||{},d=document.documentElement,m=n.deviceMemory||8,h=n.hardwareConcurrency||8,t=matchMedia("(pointer:coarse)").matches;d.dataset.power=c.saveData||/2g/.test(c.effectiveType||"")||m<=2||h<=2||(t&&m<=3&&h<=4)?"low":"high";try{var p=JSON.parse(localStorage.getItem("bv:v1:prefs")||"{}");if(p.motion==="reduce")d.dataset.motion="reduce"}catch(e){}})()`;

export function powerful(): boolean {
  return document.documentElement.dataset.power !== "low";
}

export function motionAllowed(): boolean {
  return document.documentElement.dataset.motion !== "reduce" && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
