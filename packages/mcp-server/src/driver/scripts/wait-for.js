/**
 * Wait for conditions script - waits for selectors, text, or events
 *
 * @param {Object} params
 * @param {string} params.type - What to wait for: 'selector', 'text', 'gone', 'url', 'network-idle', 'dom-mutation', 'ipc-event'
 * @param {string} params.value - Selector/ref ID, text, URL substring, idle ms, or event name to wait for
 * @param {string} params.strategy - Selector strategy (applies when type is 'selector'/'gone'): 'css', 'xpath', or 'text'
 * @param {number} params.timeout - Timeout in milliseconds
 */
(async function(params) {
   const { type, value, strategy, timeout } = params;
   const startTime = Date.now();

   function resolveElement(selectorOrRef) {
      if (!selectorOrRef) return null;
      return window.__MCP__.resolveRef(selectorOrRef, strategy);
   }

   return new Promise(function(resolve, reject) {
      if (type === 'dom-mutation') {
         var timer = setTimeout(function() {
            observer.disconnect();
            reject(new Error('Timeout waiting for dom-mutation'));
         }, timeout);
         var target = value ? (resolveElement(value) || document.body) : document.body;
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
            var element = resolveElement(value);
            if (element) {
               var msg = 'Element found: ' + value;
               var count = window.__MCP__.countAll(value, strategy);
               if (count > 1) msg += ' (+' + (count - 1) + ' more match' + (count - 1 === 1 ? '' : 'es') + ')';
               resolve(msg);
               return;
            }
         } else if (type === 'gone') {
            var stillThere = resolveElement(value);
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
            reject(new Error('IPC event waiting not yet implemented in this context'));
            return;
         }

         setTimeout(check, 100);
      }

      check();
   });
})
