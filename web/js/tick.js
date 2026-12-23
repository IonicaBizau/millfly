// Steady clock. Browsers slow timers down in hidden pages, but not in workers.
setInterval(() => postMessage(0), 200);
