/**
 * Wait for conditions script - waits for selectors, text, or events.
 *
 * Resilient by design: a resolver error (e.g. the shared __MCP__ resolver not
 * yet loaded, or a bad selector) is treated as "not found yet" and the wait
 * keeps polling, so a transient failure degrades gracefully instead of failing
 * the whole wait. Polling uses a mild backoff (100ms early, 250ms later).
 *
 * @param {Object} params
 * @param {string} params.type - What to wait for: 'selector', 'text', 'gone', 'url', 'network-idle', 'dom-mutation', 'ipc-event'
 * @param {string} params.value - Selector/ref ID, text, URL substring, idle ms, or IPC event/command name to wait for
 * @param {string} params.strategy - Selector strategy (applies when type is 'selector'/'gone'): 'css', 'xpath', or 'text'
 * @param {number} params.timeout - Timeout in milliseconds
 */
(async function(params) {
   const { type, value, strategy, timeout } = params;
   const startTime = Date.now();

   // Graceful resolver: a resolver error (e.g. __MCP__ not yet loaded, or a bad
   // selector) should not kill the wait — treat it as "not found yet" and keep
   // polling, so a transient resolution failure degrades gracefully instead of
   // failing the whole wait.
   function resolveElementSafe(selectorOrRef) {
      try {
         if (!selectorOrRef) return null;
         if (window.__MCP__ && window.__MCP__.resolveRef) {
            return window.__MCP__.resolveRef(selectorOrRef, strategy);
         }
         // Fallback when the shared resolver isn't loaded: a bare CSS query.
         return document.querySelector(selectorOrRef);
      } catch (e) {
         return null;
      }
   }

   // Track how many IPC events we've already seen so an ipc-event wait only
   // resolves on a NEW event, not one that was already present.
   var ipcBaseline = null;
   function countIpcEvents() {
      try {
         if (window.__MCP_GET_IPC_EVENTS__) {
            var evts = window.__MCP_GET_IPC_EVENTS__({ limit: 1000 });
            return Array.isArray(evts) ? evts.length : (evts.events ? evts.events.length : 0);
         }
         if (window.__MCP_PENDING_IPC__) {
            return Object.keys(window.__MCP_PENDING_IPC__).length;
         }
      } catch (e) { /* ignore */ }
      return -1;
   }

   return new Promise(function(resolve, reject) {
      if (type === 'dom-mutation') {
         var timer = setTimeout(function() {
            observer.disconnect();
            reject(new Error('Timeout waiting for dom-mutation'));
         }, timeout);
         var target = value ? (resolveElementSafe(value) || document.body) : document.body;
         var observer = new MutationObserver(function(mutations) {
            clearTimeout(timer);
            observer.disconnect();
            resolve('DOM mutation detected (' + mutations.length + ' record(s))');
         });
         observer.observe(target, { childList: true, subtree: true, attributes: true, characterData: true });
         return;
      }

      var lastNetworkTime = Date.now();

      function check() {
         if (Date.now() - startTime > timeout) {
            reject(new Error('Timeout waiting for ' + type + ': ' + value));
            return;
         }

         if (type === 'selector') {
            var element = resolveElementSafe(value);
            if (element) {
               var msg = 'Element found: ' + value;
               try {
                  if (window.__MCP__ && window.__MCP__.countAll) {
                     var count = window.__MCP__.countAll(value, strategy);
                     if (count > 1) msg += ' (+' + (count - 1) + ' more match' + (count - 1 === 1 ? '' : 'es') + ')';
                  }
               } catch (e) { /* count is informational only */ }
               resolve(msg);
               return;
            }
         } else if (type === 'gone') {
            var stillThere = resolveElementSafe(value);
            var textStillThere = strategy === 'text' ? document.body.innerText.includes(value) : false;
            if (!stillThere && !textStillThere) {
               resolve('Element/text gone: ' + value);
               return;
            }
         } else if (type === 'text') {
            var found = document.body.innerText.includes(value);
            if (found) {
               resolve('Text found: ' + value);
               return;
            }
         } else if (type === 'url') {
            if (window.location.href.includes(value)) {
               resolve('URL matched: ' + window.location.href);
               return;
            }
         } else if (type === 'network-idle') {
            var idleMs = parseInt(value, 10) || 500;
            if (window.__MCP_GET_NETWORK_EVENTS__) {
               var net = window.__MCP_GET_NETWORK_EVENTS__({ limit: 1 });
               if (net.events && net.events.length > 0) {
                  var latest = net.events[0].timestamp + (net.events[0].durationMs || 0);
                  if (latest > lastNetworkTime) lastNetworkTime = latest;
               }
            }
            if (Date.now() - lastNetworkTime >= idleMs) {
               resolve('Network idle for ' + idleMs + 'ms');
               return;
            }
         } else if (type === 'ipc-event') {
            // Wait for a NEW IPC event (command invocation or emitted event).
            // Resolve when the event count grows beyond the baseline captured at
            // the start, or when an event matching `value` (a command/event name
            // substring) appears. Degrades to "any new event" when no names are
            // available to filter on.
            var current = countIpcEvents();
            if (ipcBaseline === null) {
               ipcBaseline = current < 0 ? 0 : current;
            } else if (current >= 0 && current > ipcBaseline) {
               resolve('IPC event observed (' + (current - ipcBaseline) + ' new)');
               return;
            } else if (value && current >= 0) {
               // Name-filtered: resolve when any event matches the name.
               try {
                  if (window.__MCP_GET_IPC_EVENTS__) {
                     var all = window.__MCP_GET_IPC_EVENTS__({ limit: 1000 });
                     var list = Array.isArray(all) ? all : (all.events || []);
                     var match = list.find(function(ev) {
                        var name = (ev.command || ev.event || ev.name || '').toLowerCase();
                        return name.indexOf(value.toLowerCase()) !== -1;
                     });
                     if (match) {
                        resolve('IPC event matched "' + value + '": ' + (match.command || match.event || match.name));
                        return;
                     }
                  }
               } catch (e) { /* ignore and keep polling */ }
            }
         }

         // Poll with a mild backoff (100ms early, up to 250ms later) so long
         // waits don't spin tightly, while early checks stay responsive.
         var elapsed = Date.now() - startTime;
         var delay = elapsed < 2000 ? 100 : 250;
         setTimeout(check, delay);
      }

      check();
   });
})
