// MCP Bridge: Enables eval() contexts to communicate with Tauri IPC
// This bridge is automatically injected by the mcp-bridge plugin
// It forwards DOM events from eval() contexts to Tauri IPC and back

(function() {
   'use strict';

   var ipcMonitorEnabled = false,
       originalInvoke = null,
       origLog, origDebug, origInfo, origWarn, origError, bridgeLogger;

   // MCP bridge logger - scoped with levels and tags
   function createMcpLogger(scope) {
      return {
         info: function() {
            var args = Array.prototype.slice.call(arguments);

            args.unshift('[MCP][' + scope + '][INFO]');
            console.log.apply(console, args);
         },
         warn: function() {
            var args = Array.prototype.slice.call(arguments);

            args.unshift('[MCP][' + scope + '][WARN]');
            console.warn.apply(console, args);
         },
         error: function() {
            var args = Array.prototype.slice.call(arguments);

            args.unshift('[MCP][' + scope + '][ERROR]');
            console.error.apply(console, args);
         },
         tag: function(tag, message) {
            console.error('[MCP][' + scope + '][' + tag + ']', message);
         },
      };
   }

   bridgeLogger = createMcpLogger('BRIDGE');

   // Initialize console capture so logs are captured from app startup
   function initConsoleCapture() {
      var args, message;

      if (window.__MCP_CONSOLE_LOGS__) {
         return; // Already initialized
      }

      origLog = console.log;
      origDebug = console.debug;
      origInfo = console.info;
      origWarn = console.warn;
      origError = console.error;

      window.__MCP_CONSOLE_LOGS__ = [];

      function captureLog(level, origFn) {
         return function() {
            args = Array.prototype.slice.call(arguments);

            message = args
               .map(function(a) {
                  if (typeof a !== 'object' || a === null) {
                     return String(a);
                  }
                  try {
                     return JSON.stringify(a);
                  } catch(_) {
                     // JSON.stringify fails on circular references or
                     // null-prototype objects.
                     // Values cannot be serialized — listing keys only.
                     return '[non-serializable, keys only: ' + Object.keys(a).join(', ') + ']';
                  }
               })
               .join(' ');

            if (window.__MCP_CONSOLE_LOGS__.length >= 1000) {
               window.__MCP_CONSOLE_LOGS__.shift();
            }
            window.__MCP_CONSOLE_LOGS__.push({
               level: level,
               message: message,
               timestamp: Date.now(),
            });

            origFn.apply(console, args);
         };
      }

      console.log = captureLog('log', origLog);
      console.debug = captureLog('debug', origDebug);
      console.info = captureLog('info', origInfo);
      console.warn = captureLog('warn', origWarn);
      console.error = captureLog('error', origError);

      bridgeLogger.info('Console capture initialized');
   }

   // -------------------------------------------------------------------------
   // Tauri IPC access
   //
   // `window.__TAURI__` only exists when the app sets `withGlobalTauri: true`,
   // which is NOT the default. `window.__TAURI_INTERNALS__` is always injected
   // by Tauri v2 and is what `@tauri-apps/api` itself calls underneath
   // (`invoke()` -> `__TAURI_INTERNALS__.invoke`, `emit()` ->
   // `invoke('plugin:event|emit', ...)`). Prefer internals so the bridge works
   // regardless of `withGlobalTauri`.
   // -------------------------------------------------------------------------

   function rawInvoke() {
      if (window.__TAURI_INTERNALS__ && typeof window.__TAURI_INTERNALS__.invoke === 'function') {
         return function(cmd, args) {
            return window.__TAURI_INTERNALS__.invoke(cmd, args);
         };
      }
      if (window.__TAURI__ && window.__TAURI__.core && window.__TAURI__.core.invoke) {
         return function(cmd, args) {
            return window.__TAURI__.core.invoke(cmd, args);
         };
      }
      return null;
   }

   function mcpInvoke(cmd, args) {
      var fn = rawInvoke();

      if (!fn) {
         return Promise.reject(new Error('Tauri IPC is not available in this webview'));
      }
      return fn(cmd, args);
   }

   function mcpEmit(event, payload) {
      return mcpInvoke('plugin:event|emit', { event: event, payload: payload });
   }

   function tauriReady() {
      return rawInvoke() !== null;
   }

   // Wait for Tauri API to be available
   function waitForTauri(callback) {
      if (tauriReady()) {
         // eslint-disable-next-line callback-return
         callback();
      } else {
         setTimeout(function() {
            waitForTauri(callback);
         }, 50);
      }
   }

   // =========================================================================
   // IPC Monitoring
   // =========================================================================

   function reportAround(originalFn, thisArg, cmd, args) {
      var startTime = Date.now(),
          callId = String(startTime) + '-' + Math.random().toString(16).slice(2, 8);

      window.__MCP_PENDING_IPC__ = window.__MCP_PENDING_IPC__ || {};
      window.__MCP_PENDING_IPC__[callId] = {
         command: cmd,
         args: args || {},
         startedAt: startTime,
         traceId: window.__MCP_TRACE__ ? window.__MCP_TRACE__.currentTraceId : null,
      };

      function reportEvent(result, error, duration) {
         delete window.__MCP_PENDING_IPC__[callId];
         var reportPromise;

         if (!originalInvoke) {
            return;
         }

         // Skip reporting bridge-internal commands to avoid noise
         if (typeof cmd === 'string' && cmd.startsWith('plugin:mcp-bridge|')) {
            return;
         }

         reportPromise = originalInvoke('plugin:mcp-bridge|report_ipc_event', {
            command: cmd,
            args: args || {},
            result: result,
            error: error,
            durationMs: duration,
            traceId: window.__MCP_TRACE__ ? window.__MCP_TRACE__.currentTraceId : null,
         });

         reportPromise.catch(function() {
            // Ignore errors from reporting
         });
      }

      return originalFn.apply(thisArg, [ cmd, args ])
         .then(function(result) {
            reportEvent(result, null, Date.now() - startTime);
            return result;
         })
         .catch(function(error) {
            reportEvent(null, error.message || String(error), Date.now() - startTime);
            throw error;
         });
   }

   /**
     * Enables IPC monitoring by replacing the Tauri core object.
     * Called from Rust via execute_js when start_ipc_monitor is invoked.
     *
     * Note: window.__TAURI__.core.invoke is read-only in Tauri v2, so we replace
     * the entire core object with a new one that wraps invoke.
     */
   window.__MCP_START_IPC_MONITOR__ = function() {
      var originalCore, wrappedInvoke;

      if (ipcMonitorEnabled) {
         return window.__MCP_IPC_MONITOR_STATUS__;
      }

      // Tauri defines `__TAURI_INTERNALS__.invoke` as non-writable and
      // non-configurable, so only the global API object can be wrapped. It exists
      // only with `withGlobalTauri: true`, and it does not see a call that the app
      // makes with `import { invoke } from '@tauri-apps/api/core'`.
      if (window.__TAURI__ && window.__TAURI__.core && window.__TAURI__.core.invoke) {
         originalCore = window.__TAURI__.core;
         originalInvoke = originalCore.invoke;
         ipcMonitorEnabled = true;

         wrappedInvoke = function(cmd, args) {
            return reportAround(originalInvoke, this, cmd, args);
         };

         // Create a new core object with all original properties plus wrapped invoke
         window.__TAURI__.core = Object.assign({}, originalCore, { invoke: wrappedInvoke });

         window.__MCP_IPC_MONITOR_STATUS__ = 'active:global';
         bridgeLogger.info('IPC monitoring started');
         return window.__MCP_IPC_MONITOR_STATUS__;
      }

      window.__MCP_IPC_MONITOR_STATUS__ = 'unavailable:no-interceptable-invoke';
      bridgeLogger.error('Cannot start IPC monitor: window.__TAURI__ is absent (withGlobalTauri is off)');
      return window.__MCP_IPC_MONITOR_STATUS__;
   };

   /**
     * Disables IPC monitoring and restores the original core object.
     * Called from Rust via execute_js when stop_ipc_monitor is invoked.
     */
   window.__MCP_STOP_IPC_MONITOR__ = function() {
      if (!ipcMonitorEnabled || !originalInvoke) {
         window.__MCP_IPC_MONITOR_STATUS__ = 'inactive';
         return window.__MCP_IPC_MONITOR_STATUS__;
      }

      // Restore original invoke by creating a new core object
      window.__TAURI__.core = Object.assign({}, window.__TAURI__.core, { invoke: originalInvoke });
      originalInvoke = null;

      ipcMonitorEnabled = false;
      window.__MCP_IPC_MONITOR_STATUS__ = 'inactive';

      bridgeLogger.info('IPC monitoring stopped');
      return window.__MCP_IPC_MONITOR_STATUS__;
   };

   // =========================================================================
   // Element Picker Shared Helpers
   // =========================================================================

   /**
    * Generates a unique CSS selector for a given element by traversing up the DOM.
    * @param {Element} el
    * @returns {string}
    */
   function generateUniqueSelector(el) {
      var parts = [],
          current = el,
          part, parent, siblings, index, totalSameTag, i;

      while (current && current !== document.documentElement) {
         if (current.id) {
            parts.unshift('#' + current.id);
            break;
         }

         part = current.tagName.toLowerCase();
         parent = current.parentElement;

         if (parent) {
            siblings = parent.children;
            index = 0;

            for (i = 0; i < siblings.length; i += 1) {
               if (siblings[i].tagName === current.tagName) {
                  index += 1;
               }
               if (siblings[i] === current) {
                  break;
               }
            }

            // Only add nth-of-type if there are multiple siblings of the same tag
            totalSameTag = 0;

            for (i = 0; i < siblings.length; i += 1) {
               if (siblings[i].tagName === current.tagName) {
                  totalSameTag += 1;
               }
            }

            if (totalSameTag > 1) {
               part += ':nth-of-type(' + index + ')';
            }
         }

         parts.unshift(part);
         current = parent;
      }

      return parts.join(' > ');
   }

   /**
    * Generates an XPath for a given element. More robust than CSS selectors for
    * uniquely identifying elements in the DOM tree.
    * @param {Element} el
    * @returns {string}
    */
   function generateXPath(el) {
      var nodeElem = el,
          parts = [],
          nbOfPreviousSiblings, hasNextSiblings, sibling, prefix, nth;

      while (nodeElem && nodeElem.nodeType === 1) { // ELEMENT_NODE
         if (nodeElem.id) {
            parts.unshift('*[@id="' + nodeElem.id + '"]');
            break;
         }

         nbOfPreviousSiblings = 0;
         hasNextSiblings = false;

         sibling = nodeElem.previousSibling;
         while (sibling) {
            if (sibling.nodeType !== 10 && sibling.nodeName === nodeElem.nodeName) { // not DOCUMENT_TYPE_NODE
               nbOfPreviousSiblings += 1;
            }
            sibling = sibling.previousSibling;
         }

         sibling = nodeElem.nextSibling;
         while (sibling) {
            if (sibling.nodeName === nodeElem.nodeName) {
               hasNextSiblings = true;
               break;
            }
            sibling = sibling.nextSibling;
         }

         prefix = nodeElem.prefix ? nodeElem.prefix + ':' : '';
         nth = (nbOfPreviousSiblings || hasNextSiblings)
            ? '[' + (nbOfPreviousSiblings + 1) + ']'
            : '';

         parts.unshift(prefix + nodeElem.localName + nth);
         nodeElem = nodeElem.parentElement;
      }

      return parts.length ? '/' + parts.join('/') : '';
   }

   /**
    * Finds the best element at a given point, filtering out SVG internals and
    * MCP picker UI elements. Uses elementsFromPoint for more robust detection.
    * @param {number} x
    * @param {number} y
    * @returns {Element|null}
    */
   function getElementAtPoint(x, y) {
      var elements, i, el, rect;

      if (!Number.isFinite(x) || !Number.isFinite(y)) {
         return null;
      }

      elements = document.elementsFromPoint(x, y);

      for (i = 0; i < elements.length; i++) {
         el = elements[i];

         // Skip SVG internal elements (lines, paths, rects inside SVGs)
         if (el.closest && el.closest('svg') && el.tagName.toLowerCase() !== 'svg') {
            continue;
         }

         // Skip picker UI elements
         if (el.getAttribute && el.getAttribute('data-mcp-picker')) {
            continue;
         }
         if (el.closest && el.closest('[data-mcp-picker]')) {
            continue;
         }

         // Verify the element is actually at the point via bounding rect
         rect = el.getBoundingClientRect();
         if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) {
            return el;
         }
      }

      return null;
   }

   /**
    * Collects rich metadata about a DOM element.
    * @param {Element} el
    * @returns {Object}
    */
   function collectElementMetadata(el) {
      var rect = el.getBoundingClientRect(),
          cs = window.getComputedStyle(el),
          attrs = {},
          styleProps, computedStyles, parentChain, ancestor, ancestorRect, parentInfo, textContent,
          i, attr;

      for (i = 0; i < el.attributes.length; i += 1) {
         attr = el.attributes[i];
         attrs[attr.name] = attr.value;
      }

      styleProps = [
         'display', 'position', 'visibility', 'opacity',
         'color', 'background-color', 'font-size', 'font-family',
         'padding', 'margin', 'border', 'width', 'height',
         'z-index', 'overflow',
      ];
      computedStyles = {};

      for (i = 0; i < styleProps.length; i += 1) {
         computedStyles[styleProps[i]] = cs.getPropertyValue(styleProps[i]);
      }

      // Build structured parent chain (richer than just string descriptors)
      parentChain = [];
      ancestor = el.parentElement;

      while (ancestor && ancestor !== document.documentElement && parentChain.length < 5) {
         ancestorRect = ancestor.getBoundingClientRect();
         parentInfo = {
            tag: ancestor.tagName.toLowerCase(),
            id: ancestor.id || null,
            classes: ancestor.className && typeof ancestor.className === 'string'
               ? ancestor.className.trim().split(/\s+/).filter(Boolean)
               : [],
            boundingRect: {
               x: ancestorRect.x,
               y: ancestorRect.y,
               width: ancestorRect.width,
               height: ancestorRect.height,
            },
         };

         parentChain.push(parentInfo);
         ancestor = ancestor.parentElement;
      }

      textContent = (el.textContent || '').trim();

      if (textContent.length > 500) {
         textContent = textContent.substring(0, 500) + '...';
      }

      return {
         tag: el.tagName.toLowerCase(),
         id: el.id || null,
         classes: el.className && typeof el.className === 'string' ? el.className.trim().split(/\s+/).filter(Boolean) : [],
         attributes: attrs,
         textContent: textContent,
         boundingRect: {
            x: rect.x,
            y: rect.y,
            width: rect.width,
            height: rect.height,
            top: rect.top,
            right: rect.right,
            bottom: rect.bottom,
            left: rect.left,
         },
         cssSelector: generateUniqueSelector(el),
         xpath: generateXPath(el),
         computedStyles: computedStyles,
         parentChain: parentChain,
         timestamp: Date.now(),
      };
   }

   // Expose helpers on window for reuse by element-picker.js
   window.__MCP_COLLECT_ELEMENT_METADATA__ = collectElementMetadata;
   window.__MCP_GENERATE_SELECTOR__ = generateUniqueSelector;
   window.__MCP_GET_ELEMENT_AT_POINT__ = getElementAtPoint;

   waitForTauri(function() {
      bridgeLogger.info('Tauri API available, initializing bridge');

      // Initialize console capture immediately so logs are captured from the start
      initConsoleCapture();

      // Capture unhandled JS errors and promise rejections while preserving
      // default behavior
      if (!window.__MCP_UNHANDLED_ERRORS_CAPTURED__) {
         window.__MCP_UNHANDLED_ERRORS_CAPTURED__ = true;

         window.addEventListener('error', function(event) {
            var message, source, line;

            try {
               message = event.message || 'Unhandled error';
               source = event.filename ? ' at ' + event.filename : '';
               line = typeof event.lineno === 'number' ? ':' + event.lineno : '';

               bridgeLogger.tag('UNHANDLED_ERROR', message + source + line);
            } catch(e) {
               // Best-effort logging; do not interfere with default handling
            }
         });

         window.addEventListener('unhandledrejection', function(event) {
            var reason, reasonMessage;

            try {
               reason = event.reason;

               if (reason && typeof reason === 'object') {
                  if (reason instanceof Error && reason.message) {
                     reasonMessage = reason.message;
                  } else {
                     try {
                        reasonMessage = JSON.stringify(reason);
                     } catch(e) {
                        reasonMessage = String(reason);
                     }
                  }
               } else {
                  reasonMessage = String(reason);
               }

               bridgeLogger.tag('UNHANDLED_REJECTION', reasonMessage);
            } catch(e) {
               // Best-effort logging; do not interfere with default handling
            }
         });
      }

      // =====================================================================
      // User-initiated element pointing (Alt+Shift+Click)
      // =====================================================================
      document.addEventListener('click', function(e) {
         var el, metadata, flashDiv;

         if (!e.altKey || !e.shiftKey) {
            return;
         }

         e.preventDefault();
         e.stopPropagation();

         el = e.target;

         if (!el || el.nodeType !== 1) {
            return;
         }

         metadata = collectElementMetadata(el);
         window.__MCP_POINTED_ELEMENT__ = metadata;

         // Visual flash feedback (green border, fades out)
         flashDiv = document.createElement('div');
         flashDiv.style.cssText = 'position:fixed;z-index:2147483647;pointer-events:none;' +
            'border:3px solid #22C55E;background:rgba(34,197,94,0.1);transition:opacity 0.5s;' +
            'top:' + metadata.boundingRect.top + 'px;' +
            'left:' + metadata.boundingRect.left + 'px;' +
            'width:' + metadata.boundingRect.width + 'px;' +
            'height:' + metadata.boundingRect.height + 'px;';
         document.body.appendChild(flashDiv);

         setTimeout(function() {
            flashDiv.style.opacity = '0';
         }, 1000);
         setTimeout(function() {
            if (flashDiv.parentNode) {
               flashDiv.parentNode.removeChild(flashDiv);
            }
         }, 1500);

         // Emit Tauri event for the Rust forwarder
         mcpEmit('__element_pointed', metadata).catch(function(emitErr) {
            bridgeLogger.error('Failed to emit __element_pointed:', emitErr);
         });

         bridgeLogger.info('Element pointed via Alt+Shift+Click:', metadata.cssSelector);
      }, true);

      // Listen for execution requests from eval() contexts
      window.addEventListener('__mcp_exec_request', async function(event) {
         const request = event.detail;

         bridgeLogger.info('Received request:', request);

         try {
            // Forward to Tauri IPC (internals-first, works without withGlobalTauri)
            const result = await mcpInvoke(
               request.command,
               request.args
            );

            bridgeLogger.info('Command succeeded, sending response');

            // Send success response back via DOM event
            window.dispatchEvent(new CustomEvent('__mcp_exec_response', {
               detail: {
                  execId: request.execId,
                  success: true,
                  data: result,
               },
            }));
         } catch(error) {
            bridgeLogger.error('Command failed:', error);

            // Send error response back via DOM event
            window.dispatchEvent(new CustomEvent('__mcp_exec_response', {
               detail: {
                  execId: request.execId,
                  success: false,
                  error: error.message || String(error),
               },
            }));
         }
      });

      // Mark bridge as ready
      window.__MCP_BRIDGE_READY__ = true;
      bridgeLogger.info('Ready');

      // Notify Rust that the page has loaded and scripts should be re-injected
      // This is called after the bridge is ready to ensure Tauri IPC is available
      notifyPageLoaded();
   });

   // =========================================================================
   // Script Injection Functions
   // =========================================================================

   /**
    * Injects scripts into the DOM. Called by Rust when scripts need to be injected.
    * @param {Array<{id: string, type: 'inline'|'url', content: string}>} scripts
    */
   window.__MCP_INJECT_SCRIPTS__ = function(scripts) {
      var script;

      if (!Array.isArray(scripts)) {
         bridgeLogger.error('Invalid scripts array');
         return;
      }

      scripts.forEach(function(entry) {
         if (!entry || !entry.id) {
            return;
         }

         // Check if script already exists
         if (document.querySelector('script[data-mcp-script-id="' + CSS.escape(entry.id) + '"]')) {
            bridgeLogger.info('Script already exists:', entry.id);
            return;
         }

         script = document.createElement('script');

         script.setAttribute('data-mcp-script-id', entry.id);

         if (entry.type === 'url') {
            script.src = entry.content;
            script.async = true;
            script.onload = function() {
               bridgeLogger.info('URL script loaded:', entry.id);
            };
            script.onerror = function() {
               bridgeLogger.error('Failed to load URL script:', entry.id);
            };
         } else {
            // Inline script
            script.textContent = entry.content;
         }

         document.head.appendChild(script);
         bridgeLogger.info('Injected script:', entry.id);
      });
   };

   /**
    * Removes a script from the DOM by ID.
    * @param {string} scriptId
    */
   window.__MCP_REMOVE_SCRIPT__ = function(scriptId) {
      var script = document.querySelector('script[data-mcp-script-id="' + CSS.escape(scriptId) + '"]');

      if (script) {
         script.remove();
         bridgeLogger.info('Removed script:', scriptId);
      }
   };

   /**
    * Removes all MCP-managed scripts from the DOM.
    */
   window.__MCP_CLEAR_SCRIPTS__ = function() {
      var scripts = document.querySelectorAll('script[data-mcp-script-id]');

      scripts.forEach(function(s) {
         s.remove();
      });
      bridgeLogger.info('Cleared', scripts.length, 'scripts');
   };

   /**
    * Notifies Rust that the page has loaded and scripts should be re-injected.
    * Uses the Tauri event system to communicate with the plugin.
    */
   function notifyPageLoaded() {
      // Use Tauri's invoke to request script re-injection.
      // The plugin responds by calling __MCP_INJECT_SCRIPTS__ with registered scripts.
      if (tauriReady()) {
         mcpInvoke('plugin:mcp-bridge|request_script_injection')
            .catch(function(err) {
               // This command may not exist in older versions, which is fine
               bridgeLogger.warn('Script injection request:', err.message || 'not available');
            });
      }
   }

   // Also listen for navigation events to re-inject scripts
   // This handles SPA-style navigation where the page doesn't fully reload
   window.addEventListener('popstate', function() {
      bridgeLogger.info('Navigation detected (popstate)');
      notifyPageLoaded();
   });

   // =========================================================================
   // Network Monitor (fetch, XMLHttpRequest, WebSocket)
   // =========================================================================
   var networkMonitorEnabled = false,
       networkEvents = [],
       MAX_NETWORK_EVENTS = 500,
       origFetch = window.fetch,
       origXhrOpen = window.XMLHttpRequest && window.XMLHttpRequest.prototype.open,
       origXhrSend = window.XMLHttpRequest && window.XMLHttpRequest.prototype.send,
       origWebSocket = window.WebSocket,
       networkPatched = false;

   function truncateStr(val, max) {
      if (val === null || val === undefined) {
         return null;
      }
      var s = typeof val === 'string' ? val : String(val);

      return s.length > max ? s.slice(0, max) + '...[truncated]' : s;
   }

   function pushNetworkEvent(ev) {
      if (!networkMonitorEnabled) {
         return;
      }
      if (networkEvents.length >= MAX_NETWORK_EVENTS) {
         networkEvents.shift();
      }
      networkEvents.push(ev);
   }

   function ensureNetworkPatched() {
      if (networkPatched) {
         return;
      }
      networkPatched = true;

      if (typeof origFetch === 'function') {
         window.fetch = function(input, init) {
            var url = typeof input === 'string' ? input : (input && input.url ? input.url : String(input)),
                method = (init && init.method) || (input && input.method) || 'GET',
                start = Date.now(),
                traceId = window.__MCP_TRACE__ ? window.__MCP_TRACE__.currentTraceId : null,
                mockRule = window.__MCP_FIND_NETWORK_MOCK__ ? window.__MCP_FIND_NETWORK_MOCK__(url, String(method).toUpperCase()) : null;

            // Inject W3C traceparent header when tracing is active
            if (traceId && init !== false) {
               var nextInit = Object.assign({}, init || {});

               if (!nextInit.headers) {
                  nextInit.headers = { traceparent: window.__MCP_TRACE__.formatHeader(traceId) };
               } else if (typeof Headers !== 'undefined' && nextInit.headers instanceof Headers) {
                  if (!nextInit.headers.has('traceparent')) {
                     nextInit.headers.set('traceparent', window.__MCP_TRACE__.formatHeader(traceId));
                  }
               } else if (typeof nextInit.headers === 'object') {
                  nextInit.headers = Object.assign({ traceparent: window.__MCP_TRACE__.formatHeader(traceId) }, nextInit.headers);
               }
               init = nextInit;
            }

            // Serve stubbed response when a network mock rule matches
            if (mockRule) {
               return new Promise(function(resolve) {
                  var respond = function() {
                     var bodyStr = typeof mockRule.body === 'string' ? mockRule.body : JSON.stringify(mockRule.body ?? {});

                     pushNetworkEvent({
                        type: 'fetch-mock',
                        method: String(method).toUpperCase(),
                        url: url,
                        status: mockRule.status || 200,
                        ok: (mockRule.status || 200) >= 200 && (mockRule.status || 200) < 400,
                        durationMs: mockRule.delayMs || 0,
                        timestamp: start,
                        traceId: traceId,
                        error: null,
                     });
                     resolve(new Response(bodyStr, {
                        status: mockRule.status || 200,
                        headers: Object.assign({ 'content-type': 'application/json' }, mockRule.headers || {}),
                     }));
                  };

                  if (mockRule.delayMs && mockRule.delayMs > 0) {
                     setTimeout(respond, mockRule.delayMs);
                  } else {
                     respond();
                  }
               });
            }

            return origFetch.call(this, input, init).then(function(resp) {
               pushNetworkEvent({
                  type: 'fetch',
                  method: String(method).toUpperCase(),
                  url: url,
                  status: resp.status,
                  ok: resp.ok,
                  durationMs: Date.now() - start,
                  timestamp: start,
                  traceId: traceId,
                  error: null,
               });
               return resp;
            }).catch(function(err) {
               pushNetworkEvent({
                  type: 'fetch',
                  method: String(method).toUpperCase(),
                  url: url,
                  status: 0,
                  ok: false,
                  durationMs: Date.now() - start,
                  timestamp: start,
                  traceId: traceId,
                  error: truncateStr(err && err.message ? err.message : err, 500),
               });
               throw err;
            });
         };
      }

      if (origXhrOpen && origXhrSend) {
         window.XMLHttpRequest.prototype.open = function(method, url) {
            this.__mcpNetMeta = {
               method: String(method || 'GET').toUpperCase(),
               url: String(url || ''),
            };
            return origXhrOpen.apply(this, arguments);
         };
         window.XMLHttpRequest.prototype.send = function() {
            var xhr = this,
                meta = xhr.__mcpNetMeta || { method: 'GET', url: '' },
                start = Date.now();

            xhr.addEventListener('loadend', function() {
               pushNetworkEvent({
                  type: 'xhr',
                  method: meta.method,
                  url: meta.url,
                  status: xhr.status,
                  ok: xhr.status >= 200 && xhr.status < 400,
                  durationMs: Date.now() - start,
                  timestamp: start,
                  error: xhr.status === 0 ? 'network error or aborted' : null,
               });
            });
            return origXhrSend.apply(this, arguments);
         };
      }

      if (typeof origWebSocket === 'function') {
         var WrappedWS = function(url, protocols) {
            var ws = protocols !== undefined
               ? new origWebSocket(url, protocols)
               : new origWebSocket(url);

            pushNetworkEvent({
               type: 'ws',
               method: 'CONNECT',
               url: String(url),
               status: 101,
               ok: true,
               durationMs: 0,
               timestamp: Date.now(),
               error: null,
            });
            ws.addEventListener('error', function() {
               pushNetworkEvent({
                  type: 'ws',
                  method: 'ERROR',
                  url: String(url),
                  status: 0,
                  ok: false,
                  durationMs: 0,
                  timestamp: Date.now(),
                  error: 'WebSocket error',
               });
            });
            return ws;
         };

         WrappedWS.prototype = origWebSocket.prototype;
         WrappedWS.CONNECTING = origWebSocket.CONNECTING;
         WrappedWS.OPEN = origWebSocket.OPEN;
         WrappedWS.CLOSING = origWebSocket.CLOSING;
         WrappedWS.CLOSED = origWebSocket.CLOSED;
         window.WebSocket = WrappedWS;
      }
   }

   window.__MCP_START_NETWORK_MONITOR__ = function() {
      ensureNetworkPatched();
      networkMonitorEnabled = true;
      networkEvents = [];
      bridgeLogger.info('Network monitoring started');
      return { enabled: true };
   };

   window.__MCP_STOP_NETWORK_MONITOR__ = function() {
      networkMonitorEnabled = false;
      bridgeLogger.info('Network monitoring stopped');
      return { enabled: false, captured: networkEvents.length };
   };

   window.__MCP_GET_NETWORK_EVENTS__ = function(options) {
      var opts = options || {},
          list = networkEvents.slice();

      if (opts.filter) {
         var f = String(opts.filter).toLowerCase();

         list = list.filter(function(ev) {
            return (ev.url && ev.url.toLowerCase().indexOf(f) !== -1) ||
               (ev.method && ev.method.toLowerCase().indexOf(f) !== -1);
         });
      }
      if (opts.errorsOnly) {
         list = list.filter(function(ev) {
            return !ev.ok || ev.error !== null;
         });
      }
      if (opts.limit && list.length > opts.limit) {
         list = list.slice(list.length - opts.limit);
      }
      return { enabled: networkMonitorEnabled, total: networkEvents.length, events: list };
   };

   window.__MCP_CLEAR_NETWORK_EVENTS__ = function() {
      var count = networkEvents.length;

      networkEvents = [];
      return { cleared: count };
   };

   // =========================================================================
   // Custom App Debug Hook Registry (window.__MCP_BRIDGE__)
   // =========================================================================
   if (!window.__MCP_BRIDGE__) {
      var bridgeHooks = {};

      window.__MCP_BRIDGE__ = {
         register: function(name, fn, description) {
            if (typeof name !== 'string' || typeof fn !== 'function') {
               throw new Error('__MCP_BRIDGE__.register(name, fn, description) requires a string name and function');
            }
            bridgeHooks[name] = {
               name: name,
               fn: fn,
               description: description || '',
            };
         },
         list: function() {
            return Object.keys(bridgeHooks).sort().map(function(k) {
               return { name: bridgeHooks[k].name, description: bridgeHooks[k].description };
            });
         },
         call: function(name, args) {
            if (!bridgeHooks[name]) {
               return Promise.reject(new Error('JS debug hook not found: ' + name));
            }
            return Promise.resolve().then(function() {
               return bridgeHooks[name].fn(args);
            });
         },
      };
   }

   // =========================================================================
   // WebView Performance & Viewport Metrics
   // =========================================================================
   var longTasks = [];

   if (typeof window.PerformanceObserver === 'function') {
      try {
         var ltObserver = new PerformanceObserver(function(list) {
            list.getEntries().forEach(function(entry) {
               if (longTasks.length >= 50) {
                  longTasks.shift();
               }
               longTasks.push({
                  name: entry.name,
                  startTime: Math.round(entry.startTime),
                  duration: Math.round(entry.duration),
               });
            });
         });

         ltObserver.observe({ entryTypes: [ 'longtask' ] });
      } catch(e) {
         // longtask not supported on all webviews
      }
   }

   // Web Vitals: the industry-standard UI performance metrics. Each observer is
   // guarded so a webview missing one metric type still reports the others.
   var webVitals = {
      lcp: null,        // Largest Contentful Paint (ms)
      cls: 0,           // Cumulative Layout Shift (score)
      inp: null,        // Interaction to Next Paint (ms)
      ttfb: null,       // Time to First Byte (ms)
      fcp: null,        // First Contentful Paint (ms)
   };

   if (typeof window.PerformanceObserver === 'function') {
      // Largest Contentful Paint — keep the latest (final) value.
      try {
         new PerformanceObserver(function(list) {
            var entries = list.getEntries();
            var last = entries[entries.length - 1];
            if (last) webVitals.lcp = Math.round(last.startTime);
         }).observe({ type: 'largest-contentful-paint', buffered: true });
      } catch(e) { /* LCP not supported */ }

      // Cumulative Layout Shift — accumulate the session score.
      try {
         new PerformanceObserver(function(list) {
            list.getEntries().forEach(function(entry) {
               if (!entry.hadRecentInput) webVitals.cls += entry.value;
            });
         }).observe({ type: 'layout-shift', buffered: true });
      } catch(e) { /* CLS not supported */ }

      // Interaction to Next Paint — track the worst interaction latency.
      try {
         new PerformanceObserver(function(list) {
            list.getEntries().forEach(function(entry) {
               if (webVitals.inp === null || entry.duration > webVitals.inp) {
                  webVitals.inp = Math.round(entry.duration);
               }
            });
         }).observe({ type: 'event', buffered: true, durationThreshold: 40 });
      } catch(e) { /* INP not supported */ }

      // Paint timing — First Contentful Paint from the paint timeline.
      try {
         new PerformanceObserver(function(list) {
            list.getEntries().forEach(function(entry) {
               if (entry.name === 'first-contentful-paint') {
                  webVitals.fcp = Math.round(entry.startTime);
               }
            });
         }).observe({ type: 'paint', buffered: true });
      } catch(e) { /* paint not supported */ }
   }

   // Time to First Byte from the navigation timing entry (available after load).
   try {
      var navEntries = performance.getEntriesByType
         ? performance.getEntriesByType('navigation')
         : [];
      if (navEntries.length > 0) {
         webVitals.ttfb = Math.round(navEntries[0].responseStart);
      }
   } catch(e) { /* navigation timing not available */ }

   window.__MCP_GET_PERF_METRICS__ = function() {
      var mem = performance && performance.memory ? {
         usedJSHeapSize: performance.memory.usedJSHeapSize,
         totalJSHeapSize: performance.memory.totalJSHeapSize,
         jsHeapSizeLimit: performance.memory.jsHeapSizeLimit,
      } : null;

      return {
         url: window.location.href,
         title: document.title,
         viewport: { width: window.innerWidth, height: window.innerHeight },
         scroll: { x: window.scrollX, y: window.scrollY },
         devicePixelRatio: window.devicePixelRatio || 1,
         domNodeCount: document.getElementsByTagName('*').length,
         memory: mem,
         longTasks: longTasks.slice(-20),
         networkErrors: networkEvents.filter(function(ev) {
            return !ev.ok || ev.error !== null;
         }).length,
         webVitals: {
            lcp: webVitals.lcp,
            cls: Math.round(webVitals.cls * 1000) / 1000,
            inp: webVitals.inp,
            ttfb: webVitals.ttfb,
            fcp: webVitals.fcp,
         },
         timestamp: Date.now(),
      };
   };

   // Snapshot cache for diffing
   window.__MCP_LAST_SNAPSHOTS__ = window.__MCP_LAST_SNAPSHOTS__ || {};

   // =========================================================================
   // W3C Distributed Trace Propagation (window.__MCP_TRACE__)
   // =========================================================================
   function randomHex(bytes) {
      var arr = [];

      for (var i = 0; i < bytes; i++) {
         arr.push(Math.floor(Math.random() * 256).toString(16).padStart(2, '0'));
      }
      return arr.join('');
   }

   window.__MCP_TRACE__ = window.__MCP_TRACE__ || {
      currentTraceId: null,
      start: function() {
         this.currentTraceId = randomHex(16);
         ensureNetworkPatched();
         return { traceId: this.currentTraceId, traceparent: this.formatHeader(this.currentTraceId) };
      },
      stop: function() {
         var prev = this.currentTraceId;

         this.currentTraceId = null;
         return { stopped: true, previousTraceId: prev };
      },
      get: function() {
         return {
            traceId: this.currentTraceId,
            traceparent: this.currentTraceId ? this.formatHeader(this.currentTraceId) : null,
         };
      },
      formatHeader: function(traceId) {
         return '00-' + traceId + '-' + randomHex(8) + '-01';
      },
   };

   // =========================================================================
   // Shared Human + Agent Context Comments (window.__MCP_COMMENTS__)
   // =========================================================================
   if (!window.__MCP_COMMENTS__) {
      var comments = [],
          commentSeq = 1;

      window.__MCP_COMMENTS__ = {
         add: function(entry) {
            var item = {
               id: 'c' + commentSeq++,
               target: (entry && entry.target) || 'page',
               selector: (entry && entry.selector) || null,
               note: (entry && entry.note) || '',
               author: (entry && entry.author) || 'developer',
               url: window.location.href,
               resolved: false,
               timestamp: Date.now(),
            };

            comments.push(item);
            return item;
         },
         list: function(includeResolved) {
            return comments.filter(function(c) { return includeResolved || !c.resolved; });
         },
         resolve: function(id) {
            var found = comments.find(function(c) { return c.id === id; });

            if (!found) {
               throw new Error('Comment not found: ' + id);
            }
            found.resolved = true;
            return found;
         },
         clear: function() {
            var count = comments.length;

            comments = [];
            return { cleared: count };
         },
      };

      // Developer shortcut: Ctrl+Alt+Shift+Click pins an inline context comment popover (no window.prompt!)
      document.addEventListener('click', function(e) {
         if (!e.altKey || !e.shiftKey || !e.ctrlKey) {
            return;
         }
         var el = e.target;

         if (!el || el.nodeType !== 1) {
            return;
         }
         e.preventDefault();
         e.stopPropagation();
         var sel = generateUniqueSelector(el);

         var existing = document.querySelector('[data-mcp-comment-popover]');

         if (existing && existing.parentNode) {
            existing.parentNode.removeChild(existing);
         }

         var box = document.createElement('div');

         box.setAttribute('data-mcp-comment-popover', 'true');
         box.style.cssText =
            'position:fixed;top:' + Math.min(window.innerHeight - 90, Math.max(12, e.clientY + 8)) + 'px;' +
            'left:' + Math.min(window.innerWidth - 300, Math.max(12, e.clientX + 8)) + 'px;' +
            'z-index:2147483647;background:#0f172a;color:#e2e8f0;border:1px solid #38bdf8;' +
            'border-radius:8px;padding:8px;width:280px;box-shadow:0 8px 24px rgba(0,0,0,0.45);' +
            'font:12px/1.3 system-ui,sans-serif;';

         var label = document.createElement('div');

         label.textContent = 'Note for ' + sel.slice(0, 48);
         label.style.cssText = 'margin-bottom:6px;color:#94a3b8;font-size:11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';

         var input = document.createElement('input');

         input.type = 'text';
         input.placeholder = 'Describe the issue... (Enter saves, Esc cancels)';
         input.style.cssText =
            'width:100%;box-sizing:border-box;padding:6px 8px;border-radius:4px;' +
            'border:1px solid #334155;background:#1e293b;color:#f8fafc;outline:none;';

         input.addEventListener('keydown', function(ke) {
            if (ke.key === 'Escape') {
               if (box.parentNode) { box.parentNode.removeChild(box); }
            } else if (ke.key === 'Enter') {
               var val = input.value.trim();

               if (val) {
                  window.__MCP_COMMENTS__.add({ target: 'element', selector: sel, note: val, author: 'human' });
               }
               if (box.parentNode) { box.parentNode.removeChild(box); }
            }
         });

         box.appendChild(label);
         box.appendChild(input);
         document.body.appendChild(box);
         input.focus();
      }, true);
   }

   // =========================================================================
   // Interaction Recorder (window.__MCP_RECORDER__)
   // =========================================================================
   if (!window.__MCP_RECORDER__) {
      var recorderActive = false,
          recordedSteps = [];

      document.addEventListener('click', function(e) {
         if (!recorderActive || !e.target || e.target.nodeType !== 1) {
            return;
         }
         recordedSteps.push({
            action: 'click',
            selector: generateUniqueSelector(e.target),
            text: (e.target.textContent || '').trim().slice(0, 60),
            timestamp: Date.now(),
         });
      }, true);

      document.addEventListener('change', function(e) {
         if (!recorderActive || !e.target || e.target.nodeType !== 1) {
            return;
         }
         var el = e.target;

         recordedSteps.push({
            action: el.tagName === 'SELECT' ? 'select_option' : 'type',
            selector: generateUniqueSelector(el),
            value: String(el.value || '').slice(0, 200),
            timestamp: Date.now(),
         });
      }, true);

      window.__MCP_RECORDER__ = {
         start: function() {
            recordedSteps = [];
            recorderActive = true;
            return { recording: true };
         },
         stop: function() {
            recorderActive = false;
            return { recording: false, steps: recordedSteps.slice() };
         },
         get: function() {
            return { recording: recorderActive, steps: recordedSteps.slice() };
         },
         clear: function() {
            var count = recordedSteps.length;

            recordedSteps = [];
            return { cleared: count };
         },
      };
   }

   // =========================================================================
   // Network Stub / Mock Rules (window.__MCP_NETWORK_MOCKS__)
   // =========================================================================
   if (!window.__MCP_NETWORK_MOCKS__) {
      var mockRules = [],
          mockSeq = 1;

      window.__MCP_FIND_NETWORK_MOCK__ = function(url, method) {
         for (var i = mockRules.length - 1; i >= 0; i--) {
            var r = mockRules[i];

            if (r.method && r.method !== '*' && r.method.toUpperCase() !== method) {
               continue;
            }
            if (url.indexOf(r.urlPattern) !== -1) {
               return r;
            }
         }
         return null;
      };

      window.__MCP_NETWORK_MOCKS__ = {
         add: function(rule) {
            ensureNetworkPatched();
            var entry = {
               id: 'm' + mockSeq++,
               urlPattern: rule.urlPattern,
               method: rule.method || '*',
               status: rule.status || 200,
               body: rule.body,
               delayMs: rule.delayMs || 0,
               headers: rule.headers || {},
            };

            mockRules.push(entry);
            return entry;
         },
         list: function() { return mockRules.slice(); },
         clear: function() {
            var count = mockRules.length;

            mockRules = [];
            return { cleared: count };
         },
      };
   }

   // =========================================================================
   // Deterministic Clock Control (window.__MCP_CLOCK__)
   // =========================================================================
   if (!window.__MCP_CLOCK__) {
      var origDateNow = Date.now,
          frozenTime = null;

      window.__MCP_CLOCK__ = {
         freeze: function(ms) {
            frozenTime = typeof ms === 'number' ? ms : origDateNow();
            Date.now = function() { return frozenTime; };
            return { frozen: true, now: frozenTime };
         },
         tick: function(ms) {
            if (frozenTime === null) {
               frozenTime = origDateNow();
               Date.now = function() { return frozenTime; };
            }
            frozenTime += ms || 0;
            return { frozen: true, now: frozenTime };
         },
         restore: function() {
            frozenTime = null;
            Date.now = origDateNow;
            return { frozen: false, now: origDateNow() };
         },
         status: function() {
            return { frozen: frozenTime !== null, now: Date.now() };
         },
      };
   }

   // =========================================================================
   // WebView State Snapshots / Time-Travel (window.__MCP_STATE_SNAPSHOTS__)
   // =========================================================================
   if (!window.__MCP_STATE_SNAPSHOTS__) {
      var stateSnaps = {};

      function dumpStorage(store) {
         var out = {};

         try {
            if (!store) {
               return out;
            }
            for (var i = 0; i < store.length; i++) {
               var k = store.key(i);

               if (k !== null) {
                  out[k] = store.getItem(k);
               }
            }
         } catch(e) {
            // Sandboxed / opaque-origin iframe guard
         }
         return out;
      }

      function safeReadCookie() {
         try {
            return document.cookie || '';
         } catch(e) {
            return '';
         }
      }

      window.__MCP_STATE_SNAPSHOTS__ = {
         save: function(name) {
            stateSnaps[name] = {
               name: name,
               url: window.location.href,
               localStorage: dumpStorage(window.localStorage),
               sessionStorage: dumpStorage(window.sessionStorage),
               cookie: safeReadCookie(),
               savedAt: Date.now(),
            };
            return { saved: true, name: name, keys: Object.keys(stateSnaps[name].localStorage).length };
         },
         list: function() {
            return Object.keys(stateSnaps).map(function(k) {
               return {
                  name: k,
                  url: stateSnaps[k].url,
                  savedAt: stateSnaps[k].savedAt,
                  localKeys: Object.keys(stateSnaps[k].localStorage).length,
                  sessionKeys: Object.keys(stateSnaps[k].sessionStorage).length,
               };
            });
         },
         restore: function(name) {
            var s = stateSnaps[name];

            if (!s) {
               throw new Error('State snapshot not found: ' + name);
            }
            window.localStorage.clear();
            Object.keys(s.localStorage).forEach(function(k) { window.localStorage.setItem(k, s.localStorage[k]); });
            window.sessionStorage.clear();
            Object.keys(s.sessionStorage).forEach(function(k) { window.sessionStorage.setItem(k, s.sessionStorage[k]); });
            if (s.cookie) {
               s.cookie.split(';').forEach(function(part) {
                  document.cookie = part.trim() + '; path=/';
               });
            }
            return { restored: true, name: name, url: s.url };
         },
         remove: function(name) {
            var existed = Boolean(stateSnaps[name]);

            delete stateSnaps[name];
            return { removed: existed, name: name };
         },
      };
   }

   // =========================================================================
   // 1. In-App Floating AI HUD Overlay (window.__MCP_HUD__)
   // =========================================================================
   if (!window.__MCP_HUD__) {
      var hudEl = null,
          hudTimer = null;

      function updateHudContent() {
         if (!hudEl) {
            return;
         }
         var errs = (window.__MCP_CONSOLE_LOGS__ || []).filter(function(l) { return l.level === 'error'; }).length;

         var netErrs = (networkEvents || []).filter(function(ev) { return !ev.ok || ev.error !== null; }).length;

         var commentCount = window.__MCP_COMMENTS__ ? window.__MCP_COMMENTS__.list(false).length : 0;

         var traceId = window.__MCP_TRACE__ && window.__MCP_TRACE__.currentTraceId
            ? window.__MCP_TRACE__.currentTraceId.slice(0, 8)
            : 'off';

         var nodes = document.getElementsByTagName('*').length;

         hudEl.textContent =
            'MCP HUD | DOM: ' + nodes +
            ' | JS Err: ' + errs +
            ' | Net Err: ' + netErrs +
            ' | Notes: ' + commentCount +
            ' | Trace: ' + traceId;
      }

      window.__MCP_HUD__ = {
         show: function() {
            if (!hudEl) {
               hudEl = document.createElement('div');
               hudEl.setAttribute('data-mcp-hud', 'true');
               hudEl.style.cssText =
                  'position:fixed;bottom:10px;right:10px;z-index:2147483646;' +
                  'background:rgba(15,23,42,0.88);color:#e2e8f0;border:1px solid #38bdf8;' +
                  'border-radius:8px;padding:6px 10px;font:11px/1.3 ui-monospace,monospace;' +
                  'pointer-events:none;box-shadow:0 4px 14px rgba(0,0,0,0.35);';
               document.body.appendChild(hudEl);
            }
            updateHudContent();
            if (!hudTimer) {
               hudTimer = setInterval(updateHudContent, 1000);
            }
            return { visible: true };
         },
         hide: function() {
            if (hudTimer) {
               clearInterval(hudTimer);
               hudTimer = null;
            }
            if (hudEl && hudEl.parentNode) {
               hudEl.parentNode.removeChild(hudEl);
            }
            hudEl = null;
            return { visible: false };
         },
         status: function() {
            return { visible: Boolean(hudEl) };
         },
      };
   }

   // =========================================================================
   // 2. Crash "Black Box" Flight Recorder (window.__MCP_BLACK_BOX__)
   // =========================================================================
   if (!window.__MCP_BLACK_BOX__) {
      var bbEvents = [],
          bbFrozen = null,
          MAX_BB_EVENTS = 120;

      function pushBb(kind, data) {
         if (bbFrozen) {
            return;
         }
         if (bbEvents.length >= MAX_BB_EVENTS) {
            bbEvents.shift();
         }
         bbEvents.push({ timestamp: Date.now(), kind: kind, data: data });
      }

      document.addEventListener('click', function(e) {
         if (!e.target || e.target.nodeType !== 1) {
            return;
         }
         pushBb('click', {
            selector: generateUniqueSelector(e.target),
            text: (e.target.textContent || '').trim().slice(0, 40),
         });
      }, true);

      window.addEventListener('error', function(e) {
         pushBb('error', { message: e.message, file: e.filename, line: e.lineno });
         if (!bbFrozen) {
            bbFrozen = {
               frozenAt: Date.now(),
               reason: e.message || 'Unhandled error',
               url: window.location.href,
               events: bbEvents.slice(),
            };
         }
      });

      window.__MCP_BLACK_BOX__ = {
         status: function() {
            return {
               eventCount: bbEvents.length,
               frozen: Boolean(bbFrozen),
               reason: bbFrozen ? bbFrozen.reason : null,
            };
         },
         dump: function() {
            return bbFrozen || {
               frozenAt: null,
               reason: 'manual dump',
               url: window.location.href,
               events: bbEvents.slice(),
            };
         },
         clear: function() {
            bbEvents = [];
            bbFrozen = null;
            return { cleared: true };
         },
      };
   }

   // =========================================================================
   // 3. Layout Overflow & Subtree Heatmap (window.__MCP_HEATMAP__)
   // =========================================================================
   if (!window.__MCP_HEATMAP__) {
      var heatmapOverlays = [];

      function clearHeatmap() {
         heatmapOverlays.forEach(function(el) { if (el.parentNode) { el.parentNode.removeChild(el); } });
         heatmapOverlays = [];
      }

      window.__MCP_HEATMAP__ = {
         showOverflow: function() {
            clearHeatmap();
            var docW = document.documentElement.clientWidth,
                flagged = [],
                all = document.querySelectorAll('*');

            for (var i = 0; i < all.length; i++) {
               var el = all[i];

               if (el.getAttribute && (el.getAttribute('data-mcp-hud') || el.getAttribute('data-mcp-heatmap'))) {
                  continue;
               }
               var r = el.getBoundingClientRect();

               if (r.width > 0 && r.height > 0 && (r.right > docW + 1 || r.left < -1)) {
                  var box = document.createElement('div');

                  box.setAttribute('data-mcp-heatmap', 'true');
                  box.style.cssText =
                     'position:fixed;pointer-events:none;z-index:2147483645;' +
                     'border:2px solid #ef4444;background:rgba(239,68,68,0.12);' +
                     'left:' + Math.max(0, r.left) + 'px;top:' + Math.max(0, r.top) + 'px;' +
                     'width:' + Math.min(r.width, docW) + 'px;height:' + r.height + 'px;';
                  document.body.appendChild(box);
                  heatmapOverlays.push(box);
                  flagged.push({
                     selector: generateUniqueSelector(el),
                     left: Math.round(r.left),
                     right: Math.round(r.right),
                     viewportWidth: docW,
                  });
               }
            }
            return { overflowCount: flagged.length, elements: flagged.slice(0, 25) };
         },
         clear: function() {
            var count = heatmapOverlays.length;

            clearHeatmap();
            return { cleared: count };
         },
      };
   }

   // =========================================================================
   // 4. Live CSS / Design-Token Scratchpad (window.__MCP_CSS_SCRATCHPAD__)
   // =========================================================================
   if (!window.__MCP_CSS_SCRATCHPAD__) {
      var scratchStyleEl = null,
          savedVars = {};

      window.__MCP_CSS_SCRATCHPAD__ = {
         setVar: function(name, value) {
            if (!name || name.indexOf('--') !== 0) {
               throw new Error('CSS custom property name must start with --');
            }
            if (!Object.prototype.hasOwnProperty.call(savedVars, name)) {
               savedVars[name] = document.documentElement.style.getPropertyValue(name);
            }
            document.documentElement.style.setProperty(name, value);
            return { set: true, name: name, value: value };
         },
         injectCss: function(css) {
            if (!scratchStyleEl) {
               scratchStyleEl = document.createElement('style');
               scratchStyleEl.setAttribute('data-mcp-scratchpad', 'true');
               document.head.appendChild(scratchStyleEl);
            }
            scratchStyleEl.textContent = (scratchStyleEl.textContent || '') + '\n' + css;
            return { injected: true, length: scratchStyleEl.textContent.length };
         },
         list: function() {
            return {
               vars: Object.keys(savedVars).map(function(k) {
                  return { name: k, value: document.documentElement.style.getPropertyValue(k) };
               }),
               cssLength: scratchStyleEl ? scratchStyleEl.textContent.length : 0,
            };
         },
         clear: function() {
            Object.keys(savedVars).forEach(function(k) {
               if (savedVars[k]) {
                  document.documentElement.style.setProperty(k, savedVars[k]);
               } else {
                  document.documentElement.style.removeProperty(k);
               }
            });
            savedVars = {};
            if (scratchStyleEl && scratchStyleEl.parentNode) {
               scratchStyleEl.parentNode.removeChild(scratchStyleEl);
            }
            scratchStyleEl = null;
            return { cleared: true };
         },
      };
   }

   // =========================================================================
   // 5. Window Ghosting / Design Reference Overlay (window.__MCP_GHOST_OVERLAY__)
   // =========================================================================
   if (!window.__MCP_GHOST_OVERLAY__) {
      var ghostEl = null;

      window.__MCP_GHOST_OVERLAY__ = {
         show: function(src, opacity) {
            if (!ghostEl) {
               ghostEl = document.createElement('img');
               ghostEl.setAttribute('data-mcp-ghost', 'true');
               ghostEl.style.cssText =
                  'position:fixed;inset:0;width:100vw;height:100vh;object-fit:contain;' +
                  'pointer-events:none;z-index:2147483644;';
               document.body.appendChild(ghostEl);
            }
            ghostEl.src = src;
            ghostEl.style.opacity = String(typeof opacity === 'number' ? opacity : 0.4);
            return { visible: true, opacity: Number(ghostEl.style.opacity) };
         },
         clear: function() {
            if (ghostEl && ghostEl.parentNode) {
               ghostEl.parentNode.removeChild(ghostEl);
            }
            ghostEl = null;
            return { visible: false };
         },
      };
   }

   // =========================================================================
   // Layer B: rrweb-Style DOM Mutation Replay (window.__MCP_SESSION_REPLAY__)
   // =========================================================================
   if (!window.__MCP_SESSION_REPLAY__) {
      var replayEvents = [],
          replayObserver = null,
          replayActive = false,
          MAX_REPLAY_EVENTS = 1000;

      function pushReplayEvent(type, payload) {
         if (!replayActive) {
            return;
         }
         if (replayEvents.length >= MAX_REPLAY_EVENTS) {
            replayEvents.shift();
         }
         replayEvents.push({
            t: Date.now(),
            type: type,
            url: window.location.href,
            data: payload,
         });
      }

      document.addEventListener('click', function(e) {
         if (!replayActive || !e.target || e.target.nodeType !== 1) {
            return;
         }
         pushReplayEvent('click', {
            selector: generateUniqueSelector(e.target),
            text: (e.target.textContent || '').trim().slice(0, 80),
            x: Math.round(e.clientX),
            y: Math.round(e.clientY),
         });
      }, true);

      document.addEventListener('input', function(e) {
         if (!replayActive || !e.target || e.target.nodeType !== 1) {
            return;
         }
         pushReplayEvent('input', {
            selector: generateUniqueSelector(e.target),
            value: String(e.target.value || '').slice(0, 200),
         });
      }, true);

      window.addEventListener('scroll', function() {
         if (!replayActive) {
            return;
         }
         pushReplayEvent('scroll', { x: Math.round(window.scrollX), y: Math.round(window.scrollY) });
      }, { passive: true });

      window.addEventListener('error', function(e) {
         pushReplayEvent('error', { message: e.message, file: e.filename, line: e.lineno });
      });

      window.__MCP_SESSION_REPLAY__ = {
         start: function() {
            replayEvents = [];
            replayActive = true;
            if (!replayObserver && typeof MutationObserver === 'function') {
               replayObserver = new MutationObserver(function(mutations) {
                  var summary = mutations.slice(0, 10).map(function(m) {
                     return {
                        kind: m.type,
                        target: m.target && m.target.nodeType === 1 ? generateUniqueSelector(m.target) : '#text',
                        added: m.addedNodes ? m.addedNodes.length : 0,
                        removed: m.removedNodes ? m.removedNodes.length : 0,
                        attr: m.attributeName || undefined,
                     };
                  });

                  pushReplayEvent('mutation', { count: mutations.length, sample: summary });
               });
               replayObserver.observe(document.body || document.documentElement, {
                  childList: true,
                  subtree: true,
                  attributes: true,
                  characterData: false,
               });
            }
            pushReplayEvent('start', { title: document.title });
            return { recording: true, events: replayEvents.length };
         },
         stop: function() {
            replayActive = false;
            if (replayObserver) {
               replayObserver.disconnect();
               replayObserver = null;
            }
            return { recording: false, eventCount: replayEvents.length };
         },
         get: function(limit) {
            var list = replayEvents.slice();

            if (limit && list.length > limit) {
               list = list.slice(list.length - limit);
            }
            return { recording: replayActive, total: replayEvents.length, events: list };
         },
         search: function(query) {
            var q = String(query || '').toLowerCase();

            var matches = replayEvents.filter(function(ev) {
               return JSON.stringify(ev).toLowerCase().indexOf(q) !== -1;
            });

            return { query: query, matchCount: matches.length, events: matches.slice(-100) };
         },
         clear: function() {
            var count = replayEvents.length;

            replayEvents = [];
            return { cleared: count };
         },
      };
   }

   // =========================================================================
   // Layer C: WebView MediaRecorder Video Clip (window.__MCP_VIDEO_RECORDER__)
   // =========================================================================
   if (!window.__MCP_VIDEO_RECORDER__) {
      var mediaRecorder = null,
          recordedChunks = [],
          videoMime = 'video/webm';

      window.__MCP_VIDEO_RECORDER__ = {
         start: async function() {
            if (mediaRecorder && mediaRecorder.state === 'recording') {
               return { recording: true, alreadyRecording: true };
            }
            if (!navigator.mediaDevices || typeof navigator.mediaDevices.getDisplayMedia !== 'function' || typeof MediaRecorder !== 'function') {
               throw new Error('MediaRecorder / getDisplayMedia not supported in this webview');
            }
            var stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });

            recordedChunks = [];
            mediaRecorder = new MediaRecorder(stream, { mimeType: MediaRecorder.isTypeSupported('video/webm;codecs=vp9') ? 'video/webm;codecs=vp9' : videoMime });
            mediaRecorder.ondataavailable = function(ev) {
               if (ev.data && ev.data.size > 0) {
                  recordedChunks.push(ev.data);
               }
            };
            mediaRecorder.start(500);
            return { recording: true, mimeType: mediaRecorder.mimeType };
         },
         stop: function() {
            return new Promise(function(resolve, reject) {
               if (!mediaRecorder || mediaRecorder.state !== 'recording') {
                  resolve({ recording: false, message: 'No active video recording' });
                  return;
               }
               var mr = mediaRecorder;

               mr.onstop = function() {
                  var tracks = mr.stream ? mr.stream.getTracks() : [];

                  tracks.forEach(function(t) { t.stop(); });
                  var blob = new Blob(recordedChunks, { type: mr.mimeType || videoMime });

                  var reader = new FileReader();

                  reader.onloadend = function() {
                     resolve({
                        recording: false,
                        mimeType: blob.type,
                        byteSize: blob.size,
                        dataUrl: reader.result,
                     });
                  };
                  reader.onerror = function() { reject(new Error('Failed to encode recorded video')); };
                  reader.readAsDataURL(blob);
               };
               mr.stop();
            });
         },
         status: function() {
            return {
               recording: Boolean(mediaRecorder && mediaRecorder.state === 'recording'),
               chunks: recordedChunks.length,
            };
         },
      };
   }
   // Layer D: Channel<T> Stream Inspector & Hanging IPC Helper
   window.__MCP_GET_HANGING_IPC__ = function(thresholdMs) {
      var limit = typeof thresholdMs === 'number' ? thresholdMs : 3000,
          now = Date.now(),
          pending = window.__MCP_PENDING_IPC__ || {},
          hanging = [];

      Object.keys(pending).forEach(function(id) {
         var entry = pending[id],
             elapsed = now - entry.startedAt;

         if (elapsed >= limit) {
            hanging.push({
               id: id,
               command: entry.command,
               elapsedMs: elapsed,
               traceId: entry.traceId,
               args: entry.args,
            });
         }
      });
      return { thresholdMs: limit, totalPending: Object.keys(pending).length, hanging: hanging };
   };

   if (!window.__MCP_CHANNEL_STATS__) {
      var channels = {};

      window.__MCP_CHANNEL_STATS__ = {
         record: function(name, byteSize) {
            var now = Date.now(),
                ch = channels[name] || { name: name, chunks: 0, bytes: 0, startedAt: now, firstChunkAt: now, lastChunkAt: now };

            ch.chunks += 1;
            ch.bytes += byteSize || 0;
            ch.lastChunkAt = now;
            channels[name] = ch;
         },
         list: function() {
            return Object.keys(channels).map(function(k) { return channels[k]; });
         },
         clear: function() {
            channels = {};
            return { cleared: true };
         },
      };
   }
}());
