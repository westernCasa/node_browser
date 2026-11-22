// B130: Loop on the phone. While a video plays, the Capture button becomes
// Loop: a tap loops the last 30 s, a tap while looping stops; holding it
// opens the loop drawer. The scripts are core/page-scripts.js's loopScript
// and momentScript (the desktop's B70 loops and B88 moments). No React
// imports (tested in Node).
const { loopScript, momentScript } = require("../../core/page-scripts");

const TAP_SECS = 30;
const LENGTHS = [
  { secs: 30, label: "30 s" },
  { secs: 60, label: "1 min" },
  { secs: 300, label: "5 min" },
];

// "41:12" (the trail file's moment times).
function clock(t) {
  t = Math.max(0, Math.round(Number(t) || 0));
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = String(t % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

// op: last, next, start, end, stop, get (loops); now (the time and any loop);
// save (the loop with its captions, still playing). Posts back one "loop"
// message with this request's id.
function script(op, secs) {
  if (op === "now") return `(function(){var l=${loopScript("get")};var s=${momentScript("state")};return {t:s&&s.t,a:l&&l.a,b:l&&l.b,duration:l&&l.duration};})()`;
  if (op === "save") return momentScript("loop", "play");
  return loopScript(op, secs || TAP_SECS);
}
function loopCall(id, op, secs) {
  return `(function(){var post=function(m){try{window.ReactNativeWebView.postMessage(JSON.stringify(m));}catch(e){}};
try{var r=${script(op, secs)};
if(!r||r==="none"||typeof r!=="object"){post({type:"loop",id:${JSON.stringify(id)},none:true});return;}
post({type:"loop",id:${JSON.stringify(id)},a:r.a,b:r.b,t:r.t,duration:r.duration,stopped:r.stopped===true,transcript:r.transcript||""});
}catch(e){post({type:"loop",id:${JSON.stringify(id)},none:true});}})();true;`;
}

// The loop the app shows, from a page's answer: { a, b } or null.
function loopFrom(answer) {
  if (!answer || answer.none || answer.stopped) return null;
  const a = Number(answer.a), b = Number(answer.b);
  return isFinite(a) && isFinite(b) && b > a ? { a, b } : null;
}

const loopText = (l) => `Looping ${clock(l.a)}–${clock(l.b)}`;

// What the Capture slot shows: "capture", "loop" (a video plays) or "looping".
function captureMode({ playing, looping }) {
  return looping ? "looping" : playing ? "loop" : "capture";
}

module.exports = { TAP_SECS, LENGTHS, clock, loopCall, loopFrom, loopText, captureMode };
