// B129: a two-finger pinch out (fingers apart) on a Mosaic tile or a Gallery
// card: that tab fills the screen. Returns responder props for a View; one
// finger is left alone (taps and scrolling work as before).
const OUT = 1.25; // fingers 25% further apart than they started

function spread(touches) {
  const [a, b] = touches;
  return Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY);
}

function pinchOut(onPinch) {
  let start = 0;
  let done = false;
  const two = (e) => (e.nativeEvent.touches || []).length === 2;
  return {
    onStartShouldSetResponderCapture: two,
    onMoveShouldSetResponderCapture: two,
    onResponderGrant: (e) => {
      start = two(e) ? spread(e.nativeEvent.touches) : 0;
      done = false;
    },
    onResponderMove: (e) => {
      if (!two(e) || done) return;
      const d = spread(e.nativeEvent.touches);
      if (!start) start = d;
      else if (d > start * OUT) {
        done = true;
        onPinch();
      }
    },
    onResponderTerminationRequest: () => true,
  };
}

module.exports = { pinchOut, spread, OUT };
