// Timers in a worker keep running while the tab is in the background.
setInterval(() => postMessage(0), 50);
