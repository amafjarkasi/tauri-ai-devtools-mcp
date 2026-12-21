/**
 * Focus an element. Scrolls the target into view first (so a below-the-fold
 * input is focusable) and degrades gracefully when the shared __MCP__ resolver
 * isn't loaded (falls back to a bare CSS query).
 *
 * @param {Object} params
 * @param {string} params.selector - CSS selector, XPath, text, ref ID, or "role:role:name" for element to focus
 * @param {string} params.strategy - Selector strategy: 'css', 'xpath', 'text', or 'role'
 * @param {number|null} params.nth - Zero-based index to pick one of several matching elements
 */
(function(params) {
   const { selector, strategy, nth } = params;

   // Graceful resolution: use the shared resolver when available, fall back to
   // a bare CSS query otherwise, and never throw on a resolver error.
   function resolveElementSafe(selectorOrRef) {
      try {
         if (!selectorOrRef) return null;
         if (window.__MCP__ && window.__MCP__.resolveAll) {
            var matches = window.__MCP__.resolveAll(selectorOrRef, strategy);
            if (matches.length === 0) return null;
            if (typeof nth === 'number') return matches[nth] || null;
            return matches[0];
         }
         return document.querySelector(selectorOrRef);
      } catch (e) {
         return null;
      }
   }

   const element = resolveElementSafe(selector);
   if (!element) {
      throw new Error('Element not found: ' + selector);
   }
   // Scroll into view so a below-the-fold input is focusable, then focus.
   try {
      element.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
   } catch (e) {
      try { element.scrollIntoView(false); } catch (e2) { /* non-fatal */ }
   }
   element.focus();
   var msg = 'Focused element: ' + selector;
   try {
      if (window.__MCP__ && window.__MCP__.countAll) {
         var count = window.__MCP__.countAll(selector, strategy);
         if (count > 1) msg += ' (+' + (count - 1) + ' more match' + (count - 1 === 1 ? '' : 'es') + ')';
      }
   } catch (e) { /* count is informational only */ }
   return msg;
})
