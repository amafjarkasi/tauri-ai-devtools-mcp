/**
 * Shared ref resolver - always available via window.__MCP__.resolveRef.
 * Accepts a ref ID ("e3", "ref=e3", "[ref=e3]"), CSS selector, XPath, or text.
 * Returns the DOM element, or null if not found.
 *
 * Reads window.__MCP__.reverseRefs dynamically at call time so it always
 * uses the latest snapshot's data.
 *
 * Also provides:
 * - resolveAll(selector, strategy) - returns an Array of matching elements
 * - countAll(selector, strategy)   - returns the total match count
 */
(function() {
   window.__MCP__ = window.__MCP__ || {};

   var REF_PATTERN = /^\[?(?:ref=)?(e\d+)\]?$/;

   var NON_RENDERED_TAGS = {
      SCRIPT: 1, STYLE: 1, TITLE: 1, HEAD: 1, META: 1,
      LINK: 1, TEMPLATE: 1, NOSCRIPT: 1, BASE: 1,
   };

   var INTERACTIVE_SELECTOR = 'a,button,input,select,textarea,summary,' +
      '[role=button],[role=link],[role=tab],[role=menuitem],[role=option],[tabindex]';

   function isRendered(element) {
      if (!element || element.nodeType !== 1) return false;
      if (NON_RENDERED_TAGS[element.tagName]) return false;
      if (element.hidden) return false;
      if (element.getClientRects().length === 0) return false;
      try {
         var style = window.getComputedStyle(element);
         if (style.display === 'none') return false;
         if (style.visibility === 'hidden' || style.visibility === 'collapse') return false;
      } catch (e) {
         return false;
      }
      return true;
   }

   function hasMatchingDescendant(element, needle) {
      var descendants = element.querySelectorAll('*');
      for (var i = 0; i < descendants.length; i++) {
         var el = descendants[i];
         if (!isRendered(el)) continue;
         var content = (el.textContent || '').trim();
         if (content.indexOf(needle) !== -1) return true;
      }
      return false;
   }

   function preferInteractive(el) {
      if (el.matches(INTERACTIVE_SELECTOR)) return el;
      var host = el.closest(INTERACTIVE_SELECTOR);
      return host && isRendered(host) ? host : el;
   }

   function dedupe(arr) {
      var seen = new Set();
      var result = [];
      for (var i = 0; i < arr.length; i++) {
         var el = arr[i];
         if (!seen.has(el)) {
            seen.add(el);
            result.push(el);
         }
      }
      return result;
   }

   function textCandidates(needle) {
      var all = document.body ? document.body.querySelectorAll('*') : [],
          exact = [], partial = [];

      for (var i = 0; i < all.length; i++) {
         var el = all[i],
             content = (el.textContent || '').trim(),
             attributeText = [
                el.getAttribute('placeholder'),
                el.getAttribute('aria-label'),
                el.getAttribute('title'),
             ].filter(Boolean),
             exactAttribute = attributeText.indexOf(needle) !== -1,
             partialAttribute = attributeText.some(function(value) { return value.indexOf(needle) !== -1; }),
             textMatch = content.indexOf(needle) !== -1;

         if (!textMatch && !partialAttribute) continue;
         if (!isRendered(el)) continue;
         if (textMatch && el.querySelector('*') && hasMatchingDescendant(el, needle)) continue;
         (content === needle || exactAttribute ? exact : partial).push(preferInteractive(el));
      }

      return dedupe(exact.length > 0 ? exact : partial);
   }

   // Map a tag to its implicit ARIA role, so role-based finding works on plain
   // HTML as well as explicit role="..." attributes.
   var IMPLICIT_ROLES = {
      A: 'link', BUTTON: 'button', SELECT: 'combobox', TEXTAREA: 'textbox',
      SUMMARY: 'button', H1: 'heading', H2: 'heading', H3: 'heading',
      H4: 'heading', H5: 'heading', H6: 'heading', NAV: 'navigation',
      MAIN: 'main', HEADER: 'banner', FOOTER: 'contentinfo', FORM: 'form',
      TABLE: 'table', IMG: 'img', LABEL: 'label',
      INPUT: function(el) {
         var t = (el.getAttribute('type') || 'text').toLowerCase();
         if (t === 'checkbox') return 'checkbox';
         if (t === 'radio') return 'radio';
         if (t === 'button' || t === 'submit' || t === 'reset') return 'button';
         if (t === 'search') return 'searchbox';
         return 'textbox';
      },
   };

   function roleOf(el) {
      var explicit = el.getAttribute('role');
      if (explicit) return explicit.trim().toLowerCase();
      var implicit = IMPLICIT_ROLES[el.tagName];
      return typeof implicit === 'function' ? implicit(el) : (implicit || null);
   }

   // The accessible name of an element, from the places screen readers look:
   // aria-label, aria-labelledby text, placeholder, title, or its own text.
   function accessibleName(el) {
      var label = el.getAttribute('aria-label');
      if (label) return label.trim();
      var labelledBy = el.getAttribute('aria-labelledby');
      if (labelledBy) {
         var parts = labelledBy.split(/\s+/).map(function(id) {
            var ref = document.getElementById(id);
            return ref ? (ref.textContent || '').trim() : '';
         }).filter(Boolean);
         if (parts.length) return parts.join(' ');
      }
      var placeholder = el.getAttribute('placeholder');
      if (placeholder) return placeholder.trim();
      var title = el.getAttribute('title');
      if (title) return title.trim();
      // For leaf-ish interactive elements, use their own text.
      if (!el.querySelector('*') || el.matches(INTERACTIVE_SELECTOR)) {
         return (el.textContent || '').trim();
      }
      return '';
   }

   // Role-based candidates: match elements whose (implicit or explicit) role
   // equals `role` and whose accessible name contains `name` (case-insensitive).
   // Mirrors Playwright's getByRole(role, { name }) — the most resilient
   // locator strategy, since it survives layout/class/wording churn better
   // than absolute XPath or class selectors.
   function roleCandidates(role, name) {
      var all = document.body ? document.body.querySelectorAll('*') : [];
      var exact = [], partial = [];
      var wantRole = role.toLowerCase();

      for (var i = 0; i < all.length; i++) {
         var el = all[i];
         if (!isRendered(el)) continue;
         if (roleOf(el) !== wantRole) continue;
         var acc = accessibleName(el).toLowerCase();
         if (!acc) continue;
         if (acc === name.toLowerCase()) exact.push(preferInteractive(el));
         else if (acc.indexOf(name.toLowerCase()) !== -1) partial.push(preferInteractive(el));
      }

      return dedupe(exact.length > 0 ? exact : partial);
   }

   function xpathForText(text) {
      // Escape single quotes for XPath by splitting on ' and using concat()
      if (text.indexOf("'") === -1) {
         return "//*[contains(text(), '" + text + "')]";
      }
      var parts = text.split("'");
      var expr = 'concat(' + parts.map(function(p, i) {
         return (i > 0 ? ",\"'\",": '') + "'" + p + "'";
      }).join('') + ')';
      return '//*[contains(text(), ' + expr + ')]';
   }

   // Parse a "role:button:name:Login" style selector into { role, name }.
   // Returns null when the string is not a role selector.
   function parseRoleSelector(selector) {
      var parts = selector.split(':');
      if (parts.length >= 2 && parts[0].toLowerCase() === 'role') {
         return { role: parts[1], name: parts.slice(2).join(':') };
      }
      return null;
   }

   /**
    * Resolve a single element by selector and strategy.
    * @param {string} selectorOrRef - Selector, ref ID, XPath, text, or "role:role:name"
    * @param {string} [strategy]    - 'css' (default), 'xpath', 'text', or 'role'
    * @returns {Element|null}
    */
    window.__MCP__.resolveRef = function(selectorOrRef, strategy) {
       if (!selectorOrRef) return null;

       // Ref IDs always take priority regardless of strategy
       var refMatch = selectorOrRef.match(REF_PATTERN);
       if (refMatch) {
          var reverseRefs = window.__MCP__.reverseRefs;
          if (!reverseRefs) {
             throw new Error('Ref IDs require a snapshot. Run webview_dom_snapshot first to index elements.');
          }
          return reverseRefs.get(refMatch[1]) || null;
       }

       // Role-based: "role:button:Login" (explicit or via strategy === 'role')
       var roleSel = parseRoleSelector(selectorOrRef);
       if (roleSel || strategy === 'role') {
          var role = roleSel ? roleSel.role : selectorOrRef;
          var name = roleSel ? roleSel.name : '';
          var roleCands = roleCandidates(role, name);
          return roleCands[0] || null;
       }

       if (strategy === 'text') {
          var candidates = textCandidates(selectorOrRef);
          return candidates[0] || null;
       }

       if (strategy === 'xpath') {
          var result = document.evaluate(selectorOrRef, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null);
          var node = result.singleNodeValue;
          return (node && isRendered(node)) ? node : null;
       }

       // Default: CSS selector
       return document.querySelector(selectorOrRef);
    };

/**
   * Resolve all matching elements as an Array.
   * @param {string} selector  - Selector, XPath, text, or "role:role:name"
   * @param {string} [strategy] - 'css' (default), 'xpath', 'text', or 'role'
   * @returns {Element[]}
   */
 window.__MCP__.resolveAll = function(selector, strategy) {
    if (!selector) return [];

    // Ref IDs resolve to a single element
    var refMatch = selector.match(REF_PATTERN);
    if (refMatch) {
       var el = window.__MCP__.resolveRef(selector);
       return el ? [el] : [];
    }

    // Role-based: "role:button:Login" or strategy === 'role'
    var roleSel = parseRoleSelector(selector);
    if (roleSel || strategy === 'role') {
       var role = roleSel ? roleSel.role : selector;
       var name = roleSel ? roleSel.name : '';
       return roleCandidates(role, name);
    }

    if (strategy === 'text') {
       return textCandidates(selector);
    }

    if (strategy === 'xpath') {
       var snapshot = document.evaluate(selector, document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
       var results = [];
       for (var i = 0; i < snapshot.snapshotLength; i++) {
          var node = snapshot.snapshotItem(i);
          if (node && isRendered(node)) results.push(node);
       }
       return results;
    }

    // Default: CSS
    return Array.from(document.querySelectorAll(selector));
 };

/**
     * Count all matching elements.
     * @param {string} selector  - Selector, XPath, or text
     * @param {string} [strategy] - 'css' (default), 'xpath', or 'text'
     * @returns {number}
     */
   window.__MCP__.countAll = function(selector, strategy) {
      return window.__MCP__.resolveAll(selector, strategy).length;
   };

   // Export for reuse by other scripts
   window.__MCP__.isRendered = isRendered;
   window.__MCP__.INTERACTIVE_SELECTOR = INTERACTIVE_SELECTOR;
})();
