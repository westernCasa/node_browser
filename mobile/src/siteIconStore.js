// The phone's site icons (core/site-icons.js), for components that draw a
// site's icon without being handed the services. Set once at start-up.
let store = null;
const set = (s) => (store = s);
const iconFor = (url) => (store ? store.iconFor(url) : null);
const remember = (url, hrefs) => (store ? store.remember(url, hrefs) : "");
module.exports = { set, iconFor, remember };
