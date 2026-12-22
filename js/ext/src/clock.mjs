
// A conservative server-time lower bound. No Date.now or elapsed game time is an authority fallback.
export function create(mono){if(typeof mono!=='function')throw Error('MONOTONIC_CLOCK_PORT');let anchor=null,lastMono=-Infinity,last=-Infinity;
 function local(){const t=mono();if(!Number.isFinite(t)||t<lastMono)throw Error('LOCAL_CLOCK_ROLLBACK');lastMono=t;return t;}
 function accept(serverNow,sent,received){if(![serverNow,sent,received].every(Number.isFinite)||serverNow<0||received<sent)throw Error('SERVER_CALIBRATION');
  if(anchor&&serverNow<anchor.server+(sent-anchor.received))throw Error('SERVER_CLOCK_ROLLBACK');
  anchor={server:serverNow,received,uncertainty:received-sent};
 }
 function read(){if(!anchor)throw Error('SERVER_CLOCK_UNCALIBRATED');const t=local(),value=anchor.server+(t-anchor.received);last=Math.max(last,value);return last;}
 return Object.freeze({local,accept,read,inspect:()=>({calibrated:!!anchor,uncertaintyMs:anchor?.uncertainty??null})});
}

