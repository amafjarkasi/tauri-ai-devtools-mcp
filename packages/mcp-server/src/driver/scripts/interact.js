/**
 * Webview interaction script. Handles the full interaction action set:
 * pointer (click, double-click, long-press, hover, right-click), scroll/swipe,
 * text input (type, clear, submit, press_key), form controls (focus,
 * select_option, check, uncheck, fill_form), state reading (read), and
 * drag_and_drop.
 *
 * This script is injected into the webview and executed with parameters.
 * Selector-based interactions scroll the target into view and surface a soft
 * actionability note (hidden / disabled / no rendered size) in the result.
 *
 * @param {Object} params
 * @param {string} params.action - The action to perform
 * @param {string|null} params.selector - CSS selector, XPath, text, or ref ID (e.g., "ref=e3") for the element
 * @param {string} params.strategy - Selector strategy: 'css', 'xpath', or 'text'
 * @param {number|null} params.nth - Zero-based index to pick one of several matching elements
 * @param {number|null} params.x - X coordinate
 * @param {number|null} params.y - Y coordinate
 * @param {number} params.duration - Duration for long-press or swipe
 * @param {number} params.scrollX - Horizontal scroll amount
 * @param {number} params.scrollY - Vertical scroll amount
 * @param {string|null} params.value - Option value/label (select_option), text to type (type), or key to press (press_key)
 * @param {string[]|null} params.modifiers - Modifier keys for click (Shift/Control/Alt/Meta)
 * @param {string|null} params.targetSelector - Drop target selector (drag_and_drop)
 * @param {Array|null} params.fields - {selector, value} entries for fill_form
 * @param {string|null} params.attribute - Attribute name to read (read action)
 */
(function(params) {
   const { action, selector, strategy, nth, x, y, duration, scrollX, scrollY, value, targetSelector, fields, modifiers, attribute } = params;

   // The healing method that produced the last healed element, used to report
   // confidence: 'text'/'role' are stronger signals than a fuzzy token match.
   var lastHealMethod = 'text';

   // Self-healing fallback: when the primary selector finds nothing (the element
   // moved, was renamed, or was restyled), re-anchor by treating the selector as
   // a text query, then as a role+name query, then by extracting meaningful
   // tokens from a CSS-ish selector. A broken selector usually still contains
   // the element's visible text or a recognizable token, so this recovers the
   // intended target instead of failing the interaction.
   // Returns an array of healed candidates (so an explicit nth is respected),
   // or an empty array when nothing matches.
   function healElement(selectorOrRef) {
      var resolveAll = (window.__MCP__ && window.__MCP__.resolveAll)
         ? function(sel, strat) { return window.__MCP__.resolveAll(sel, strat); }
         : function(sel) { return Array.from(document.querySelectorAll(sel)); };
      var isRendered = (window.__MCP__ && window.__MCP__.isRendered)
         ? function(el) { return window.__MCP__.isRendered(el); }
         : function(el) {
              if (!el || el.nodeType !== 1) return false;
              if (el.hidden) return false;
              if (el.getClientRects().length === 0) return false;
              try { var s = window.getComputedStyle(el); if (s.display === 'none' || s.visibility === 'hidden') return false; } catch (e) {}
              return true;
           };

      // Try the selector as visible text first.
      var asText = resolveAll(selectorOrRef, 'text');
      if (asText.length > 0) { lastHealMethod = 'text'; return asText; }

      // Then try role + accessible name, parsing "role:button:Login" or falling
      // back to a bare name (any role) when the selector looks like a name.
      var roleMatch = selectorOrRef.match(/^role:([^:]+):?(.*)$/);
      if (roleMatch) {
         var byRole = resolveAll('role:' + roleMatch[1] + ':' + (roleMatch[2] || ''), 'role');
         if (byRole.length > 0) { lastHealMethod = 'role'; return byRole; }
      }

      // Extract meaningful search tokens from the selector. For a CSS-ish
      // selector like ".btn-primary.submit-button" or "#submit-btn", pull the
      // id/class segments (splitting on . # : and whitespace) so ".submit-button"
      // can heal to an element named "Submit" or with a "submit" token.
      var tokens = selectorOrRef
         .toLowerCase()
         .split(/[.#:\s>\[\]]+/)
         .map(function(t) { return t.replace(/-([a-z])/g, function(m, c) { return c.toUpperCase(); }).replace(/[^a-z0-9]/g, ''); })
         .filter(function(t) { return t.length >= 3; });

      // Try each token as a name match against interactive elements.
      var interactive = document.querySelectorAll(
         'a,button,input,select,textarea,summary,[role],[data-testid],[tabindex]'
      );
      var rendered = [];
      for (var i = 0; i < interactive.length; i++) {
         if (isRendered(interactive[i])) rendered.push(interactive[i]);
      }

      for (var ti = 0; ti < tokens.length; ti++) {
         var token = tokens[ti];
         for (var ri = 0; ri < rendered.length; ri++) {
            var el = rendered[ri];
            var name = (
               el.getAttribute('aria-label') ||
               el.getAttribute('placeholder') ||
               el.getAttribute('title') ||
               el.getAttribute('data-testid') ||
               el.id ||
               (el.textContent || '')
            ).toLowerCase();
            if (!name) continue;
            // Exact token match wins immediately.
            if (name === token || name.indexOf(token) !== -1) { lastHealMethod = 'token'; return [el]; }
         }
      }

      // Last resort: any interactive element whose accessible name contains the
      // whole selector text (case-insensitive).
      var needle = selectorOrRef.toLowerCase();
      var lastResort = [];
      for (var ni = 0; ni < rendered.length; ni++) {
         var nel = rendered[ni];
         var nname = (
            nel.getAttribute('aria-label') ||
            nel.getAttribute('placeholder') ||
            nel.getAttribute('title') ||
            nel.getAttribute('data-testid') ||
            (nel.textContent || '')
         ).toLowerCase();
         if (nname && nname.indexOf(needle) !== -1) lastResort.push(nel);
      }
      return lastResort;
   }

   // Set when the last resolveElement call had to self-heal, so the result can
   // surface that the selector was re-anchored rather than matched directly.
   var lastHealed = false;
   // Confidence in the last resolution: 'high' (direct selector match), 'medium'
   // (healed by text/role), 'low' (fuzzy token match). Lets the agent decide
   // whether to trust the target or re-verify with a snapshot/screenshot.
   var lastConfidence = 'high';

   function resolveElement(selectorOrRef) {
      lastHealed = false;
      lastConfidence = 'high';
      if (!selectorOrRef) return null;
      // Guard against the shared resolver not being loaded yet — fall back to a
      // bare CSS query so a missing helper degrades gracefully instead of throwing.
      var matches = (window.__MCP__ && window.__MCP__.resolveAll)
         ? window.__MCP__.resolveAll(selectorOrRef, strategy)
         : Array.from(document.querySelectorAll(selectorOrRef));

      // Self-heal when the primary selector finds nothing.
      if (matches.length === 0) {
         var healed = healElement(selectorOrRef);
         if (healed.length > 0) {
            lastHealed = true;
            // Confidence by healing method: text/role are strong signals, a
            // fuzzy token match is weaker. The agent can decide whether to
            // trust the match or re-verify with a snapshot/screenshot.
            lastConfidence = lastHealMethod === 'token' ? 'low' : 'medium';
            // Respect an explicit nth even when healing: pick the nth healed
            // candidate when there are several, else the first.
            if (typeof nth === 'number' && healed[nth]) return healed[nth];
            return healed[0];
         }
         throw new Error('Element not found: ' + selectorOrRef);
      }
      if (typeof nth === 'number') {
         if (!matches[nth]) {
            throw new Error('nth=' + nth + ' is out of range, ' + matches.length + ' matches for ' + selectorOrRef);
         }
         return matches[nth];
      }
      if (matches.length > 1 && strategy === 'text') {
         throw new Error(describeAmbiguity(selectorOrRef, matches));
      }
      // Multiple direct matches: the first is a reasonable pick but not certain.
      if (matches.length > 1) {
         lastConfidence = 'medium';
      }
      return matches[0];
   }

   // A note appended to the result describing how the target was resolved and
   // how confident the driver is, so the agent knows when to trust the match or
   // re-verify (e.g. a healed/fuzzy match warrants a snapshot or screenshot).
   function healHint() {
      if (!lastHealed) {
         return lastConfidence === 'medium'
            ? ' (multiple matches; used the first — medium confidence)'
            : '';
      }
      if (lastHealMethod === 'text') {
         return ' (self-healed by visible text — medium confidence)';
      }
      if (lastHealMethod === 'role') {
         return ' (self-healed by role + accessible name — medium confidence)';
      }
      return ' (self-healed by token match — low confidence; verify with a snapshot or screenshot)';
   }

   function describeAmbiguity(selectorOrRef, matches) {
      var lines = ['Ambiguous text selector "' + selectorOrRef + '" matched ' + matches.length + ' visible elements. Pass nth, or use a CSS selector or ref.'];
      for (var i = 0; i < Math.min(matches.length, 5); i++) {
         var el = matches[i];
         var rect = el.getBoundingClientRect();
         var text = (el.textContent || '').trim().substring(0, 50);
         var tag = el.tagName.toLowerCase();
         var className = el.className || '';
         lines.push('  nth=' + i + '  ' + tag + (className ? '.' + className.split(' ')[0] : '') + '  "' + text + '"  rect ' + Math.round(rect.left) + ',' + Math.round(rect.top) + ' ' + Math.round(rect.width) + 'x' + Math.round(rect.height));
      }
      if (matches.length > 5) {
         lines.push('  ... and ' + (matches.length - 5) + ' more');
      }
      return lines.join('\n');
   }

   function matchHint() {
      var hint = '';
      // Guard against the shared resolver not being loaded — the match count is
      // informational, so a missing helper should not break the result string.
      if (selector && window.__MCP__ && window.__MCP__.countAll) {
         var count = window.__MCP__.countAll(selector, strategy);
         if (count > 1) hint += ' (+' + (count - 1) + ' more match' + (count - 1 === 1 ? '' : 'es') + ')';
      }
      // Surface self-healing so the agent knows the target was re-anchored by
      // text/role rather than matched by the given selector directly.
      hint += healHint();
      return hint;
   }

   // Is an element "actionable"? Mirrors Playwright's actionability model:
   // attached, visible (non-empty box, not visibility:hidden), enabled (not
   // disabled), editable (not readonly, for text actions), and not inert. Used
   // so interactions don't fire on a hidden/disabled/readonly/inert control.
   function isActionable(el, opts) {
      if (!el || !el.isConnected) return false;
      var checkEditable = opts && opts.checkEditable;
      if (el.disabled) return false;
      if (checkEditable && el.readOnly) return false;
      var rect = el.getBoundingClientRect();
      var style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
      if (el.closest('[inert]')) return false;
      return rect.width > 0 || rect.height > 0 || el.isContentEditable;
   }

   // Does the element actually receive pointer events at its center — i.e. is
   // it the topmost hit target (not obscured by an overlay/modal)? Mirrors
   // Playwright's "receives events" actionability check.
   function receivesEvents(el) {
      if (!el) return false;
      var rect = el.getBoundingClientRect();
      var cx = rect.left + rect.width / 2;
      var cy = rect.top + rect.height / 2;
      var top = document.elementFromPoint(cx, cy);
      return Boolean(top && (top === el || el.contains(top)));
   }

   // Is the element stable — not mid-animation? Uses the Web Animations API
   // (getAnimations) to detect running CSS/WAAPI animations, mirroring
   // Playwright's "stable" check (same box across frames). A best-effort,
   // synchronous approximation.
   function isStable(el) {
      if (!el || typeof el.getAnimations !== 'function') return true;
      try {
         return el.getAnimations().every(function(a) { return a.playState !== 'running'; });
      } catch (e) {
         return true;
      }
   }

   // Scroll an element into view and give briefly-animating UI a moment to
   // settle, so the interaction lands on a stable target. Returns the element.
   function prepareElement(el) {
      if (!el) return el;
      try {
         el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
      } catch (e) {
         try { el.scrollIntoView(false); } catch (e2) { /* non-fatal */ }
      }
      return el;
   }

   // Bound on simultaneous highlight overlays, so a rapid batch of interactions
   // doesn't stack dozens of flashes in the DOM.
   var MAX_HIGHLIGHTS = 5;

   // Briefly flash an outline on the element that was acted on, so a human
   // watching (or the agent, via a follow-up screenshot) can confirm the right
   // target was hit. Uses a temporary overlay positioned over the element so
   // it never mutates the page's own styles or layout.
   function highlightElement(el) {
      if (!el || !el.getBoundingClientRect) return;
      var rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return;
      // Drop the oldest overlay when at the cap, so rapid batches stay bounded.
      var existing = document.querySelectorAll('[data-mcp-highlight]');
      if (existing.length >= MAX_HIGHLIGHTS && existing[0].parentNode) {
         existing[0].parentNode.removeChild(existing[0]);
      }
      var overlay = document.createElement('div');
      overlay.setAttribute('aria-hidden', 'true');
      overlay.setAttribute('data-mcp-highlight', 'true');
      overlay.style.cssText =
         'position:fixed;z-index:2147483646;pointer-events:none;' +
         'left:' + rect.left + 'px;top:' + rect.top + 'px;' +
         'width:' + rect.width + 'px;height:' + rect.height + 'px;' +
         'border:2px solid #38bdf8;border-radius:4px;' +
         'box-shadow:0 0 0 2px rgba(56,189,248,0.25);' +
         'transition:opacity 220ms ease;opacity:1;';
      document.body.appendChild(overlay);
      // Fade out and remove so the highlight is a brief confirmation flash.
      setTimeout(function() {
         overlay.style.opacity = '0';
         setTimeout(function() {
            if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
         }, 240);
      }, 320);
   }

   // A soft, non-blocking actionability note appended to the result message so
   // the caller knows when an element is hidden, disabled, obscured, animating,
   // or has no box — without failing the interaction (coordinate-based clicks
   // are still valid). Covers Playwright's visible / enabled / editable /
   // receives-events / stable checks as warnings.
   function actionabilityNote(el, opts) {
      if (!el) return ' (no element at the given coordinates)';
      var notes = [];
      if (el.disabled) notes.push('disabled');
      var checkEditable = opts && opts.checkEditable;
      if (checkEditable && el.readOnly) notes.push('readonly');
      var rect = el.getBoundingClientRect();
      var style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') notes.push('hidden');
      else if (rect.width === 0 && rect.height === 0 && !el.isContentEditable) notes.push('no rendered size');
      if (el.closest('[inert]')) notes.push('inert');
      if (!notes.length && !receivesEvents(el)) notes.push('obscured by another element');
      if (!notes.length && !isStable(el)) notes.push('mid-animation');
      return notes.length ? ' (warning: element is ' + notes.join(', ') + ')' : '';
   }

   // Map a KeyboardEvent.key to the code of the key that produces it, so apps
   // that match shortcuts on `code` (e.g. Digit2, KeyA, Space) work. Mirrors
   // the keyboard tool's keyToCode mapping.
   function keyToCode(key) {
      if (/^[0-9]$/.test(key)) return 'Digit' + key;
      if (/^[a-z]$/i.test(key)) return 'Key' + key.toUpperCase();
      if (key === ' ') return 'Space';
      return key;
   }

   // Read the visible/semantic state of an element for verification. Returns a
   // compact object so an agent can assert on UI state without a screenshot.
   // Includes Playwright-style actionability signals (visible, enabled,
   // editable, receivesEvents, stable) alongside the semantic state.
   function readElementState(el) {
      var rect = el.getBoundingClientRect();
      var style = window.getComputedStyle(el);
      var state = {
         tag: el.tagName.toLowerCase(),
         text: (el.textContent || '').trim().slice(0, 500),
         value: el.value !== undefined ? String(el.value).slice(0, 500) : undefined,
         visible: isActionable(el),
         enabled: !el.disabled,
         editable: !el.disabled && !el.readOnly,
         receivesEvents: receivesEvents(el),
         stable: isStable(el),
         disabled: Boolean(el.disabled),
         checked: el.checked !== undefined ? Boolean(el.checked) : undefined,
         rect: {
            x: Math.round(rect.left),
            y: Math.round(rect.top),
            width: Math.round(rect.width),
            height: Math.round(rect.height),
         },
         display: style.display,
         ariaLabel: el.getAttribute('aria-label') || undefined,
         role: el.getAttribute('role') || undefined,
      };
      return state;
   }

   let element = null;
   let targetX, targetY;

   // Helper for React/Vue/Svelte-compatible native value assignment. Uses the
   // native prototype setter (bypasses React's value tracker), resets the
   // tracker so React detects the change, and dispatches a proper InputEvent.
   // Picks the right prototype per element type so <select> gets its own value
   // setter and a semantically correct inputType.
   function setNativeValue(el, val) {
      var proto;
      if (el.tagName === 'TEXTAREA') proto = window.HTMLTextAreaElement.prototype;
      else if (el.tagName === 'SELECT') proto = window.HTMLSelectElement.prototype;
      else proto = window.HTMLInputElement.prototype;
      var desc = proto ? Object.getOwnPropertyDescriptor(proto, 'value') : null;
      if (desc && desc.set) {
         desc.set.call(el, val);
      } else {
         el.value = val;
      }
      if (el._valueTracker) el._valueTracker.setValue('');
      // Selects fire a "change"-style insertion; text inputs use insertText /
      // deleteContentBackward depending on whether the value is being cleared.
      var inputType = el.tagName === 'SELECT'
         ? 'insertReplacementText'
         : (val === '' ? 'deleteContentBackward' : 'insertText');
      el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: inputType, data: val }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
   }

   // For type action: focus the element and set its text, dispatching the
   // input/change events that React/Vue/Svelte controlled inputs listen for.
   if (action === 'type') {
      if (!selector) throw new Error('type action requires a selector');
      if (value === null || value === undefined) {
         throw new Error('type action requires a value (the text to type)');
      }
      var typeEl = prepareElement(resolveElement(selector));
      typeEl.focus();
      if (typeEl.isContentEditable) {
         typeEl.textContent = String(value);
         typeEl.dispatchEvent(new Event('input', { bubbles: true }));
      } else {
         setNativeValue(typeEl, String(value));
      }
      highlightElement(typeEl);
      return 'Typed "' + value + '" into ' + selector + matchHint() + actionabilityNote(typeEl, { checkEditable: true });
   }

   // For clear action: empty an input/textarea/contenteditable's value.
   if (action === 'clear') {
      if (!selector) throw new Error('clear action requires a selector');
      var clearEl = prepareElement(resolveElement(selector));
      clearEl.focus();
      if (clearEl.isContentEditable) {
         clearEl.textContent = '';
      } else {
         setNativeValue(clearEl, '');
      }
      highlightElement(clearEl);
      return 'Cleared ' + selector + matchHint() + actionabilityNote(clearEl, { checkEditable: true });
   }

   // For submit action: press Enter in the element (submits a form or confirms
   // an input). Falls back to clicking the element if it is a submit button.
   if (action === 'submit') {
      if (!selector) throw new Error('submit action requires a selector');
      var submitEl = prepareElement(resolveElement(selector));
      if (submitEl.tagName === 'BUTTON' || submitEl.type === 'submit') {
         submitEl.click();
         highlightElement(submitEl);
         return 'Submitted via ' + selector + matchHint() + actionabilityNote(submitEl);
      }
      submitEl.focus();
      var enterInit = { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true };
      submitEl.dispatchEvent(new KeyboardEvent('keydown', enterInit));
      submitEl.dispatchEvent(new KeyboardEvent('keypress', enterInit));
      submitEl.dispatchEvent(new KeyboardEvent('keyup', enterInit));
      highlightElement(submitEl);
      return 'Submitted ' + selector + matchHint() + actionabilityNote(submitEl);
   }

   // For press_key action: focus the element and press a specific key
   // (e.g. "Enter", "Tab", "ArrowDown", "Escape"). The `code` is derived from
   // the key so apps matching on `code` (Digit2, KeyA, Space) also fire.
   if (action === 'press_key') {
      if (!selector) throw new Error('press_key action requires a selector');
      if (!value) throw new Error('press_key action requires a value (the key to press)');
      var keyEl = prepareElement(resolveElement(selector));
      keyEl.focus();
      var keyInit = { key: value, code: keyToCode(value), bubbles: true, cancelable: true };
      keyEl.dispatchEvent(new KeyboardEvent('keydown', keyInit));
      keyEl.dispatchEvent(new KeyboardEvent('keypress', keyInit));
      keyEl.dispatchEvent(new KeyboardEvent('keyup', keyInit));
      highlightElement(keyEl);
      return 'Pressed "' + value + '" on ' + selector + matchHint() + actionabilityNote(keyEl);
   }

   // For read action: return the element's semantic/visible state as JSON so an
   // agent can verify UI state (text, value, visibility, checked, geometry)
   // without a screenshot. Optional `attribute` reads a specific attribute.
   if (action === 'read') {
      if (!selector) throw new Error('read action requires a selector');
      var readEl = prepareElement(resolveElement(selector));
      var state = readElementState(readEl);
      if (attribute) {
         state = { attribute: attribute, value: readEl.getAttribute(attribute) };
      }
      return JSON.stringify(state);
   }

   // For fill_form action, selector is optional (each field carries its own selector)
   if (action === 'fill_form') {
      if (!Array.isArray(fields) || fields.length === 0) {
         throw new Error('fill_form action requires a non-empty fields array');
      }
      var filled = [];
      var fillWarnings = [];
      for (var fi = 0; fi < fields.length; fi++) {
         var f = fields[fi];
         var fEl = prepareElement(resolveElement(f.selector));
         var note = actionabilityNote(fEl, { checkEditable: true });
         if (note) fillWarnings.push(f.selector + note.trim());
         if (fEl.tagName === 'SELECT') {
            var opt = Array.from(fEl.options).find(function(o) { return o.value === f.value || o.text === f.value; });
            if (!opt) throw new Error('Option "' + f.value + '" not found in ' + f.selector);
            fEl.value = opt.value;
            fEl.dispatchEvent(new Event('input', { bubbles: true }));
            fEl.dispatchEvent(new Event('change', { bubbles: true }));
         } else if (fEl.type === 'checkbox' || fEl.type === 'radio') {
            var desired = f.value === true || f.value === 'true';
            if (Boolean(fEl.checked) !== desired) fEl.click();
         } else if (fEl.isContentEditable) {
            fEl.textContent = String(f.value);
            fEl.dispatchEvent(new Event('input', { bubbles: true }));
         } else {
            setNativeValue(fEl, String(f.value));
         }
         filled.push(f.selector);
      }
      var fillMsg = 'Filled ' + filled.length + ' field(s): ' + filled.join(', ');
      if (fillWarnings.length) fillMsg += ' | ' + fillWarnings.join('; ');
      return fillMsg;
   }

   // For scroll action, we don't necessarily need a selector or coordinates
   if (action === 'scroll') {
      if (selector) {
         element = prepareElement(resolveElement(selector));
      }
   } else {
      // For other actions, we need either selector or coordinates
      if (selector) {
         element = prepareElement(resolveElement(selector));
         const rect = element.getBoundingClientRect();
         targetX = rect.left + rect.width / 2;
         targetY = rect.top + rect.height / 2;
      } else if (x !== null && y !== null) {
         targetX = x;
         targetY = y;
         element = document.elementFromPoint(x, y);
      } else {
         throw new Error('Either selector or coordinates (x, y) must be provided');
      }
   }

   // Perform the interaction
   const eventOptions = {
      bubbles: true,
      cancelable: true,
      view: window,
      clientX: targetX,
      clientY: targetY,
   };

   const pointerOptions = {
      ...eventOptions,
      pointerId: 1,
      pointerType: 'mouse',
      isPrimary: true,
   };

   const rightButtonOptions = {
      ...eventOptions,
      button: 2,
      buttons: 2,
   };

   if (action === 'click') {
      if (element) {
         // Apply any modifier keys (Shift/Ctrl/Alt/Meta) to the click events.
         var mods = Array.isArray(modifiers) ? modifiers : [];
         var modInit = {
            shiftKey: mods.indexOf('Shift') !== -1,
            ctrlKey: mods.indexOf('Control') !== -1 || mods.indexOf('Ctrl') !== -1,
            altKey: mods.indexOf('Alt') !== -1,
            metaKey: mods.indexOf('Meta') !== -1 || mods.indexOf('Cmd') !== -1,
         };
         var downOpts = Object.assign({}, eventOptions, modInit);
         element.dispatchEvent(new MouseEvent('mousedown', downOpts));
         element.dispatchEvent(new MouseEvent('mouseup', downOpts));
         element.dispatchEvent(new MouseEvent('click', downOpts));
         highlightElement(element);
      }
      var modLabel = Array.isArray(modifiers) && modifiers.length ? ' with ' + modifiers.join('+') : '';
      return `Clicked at (${targetX}, ${targetY})${modLabel}` + matchHint() + actionabilityNote(element);
   }

   if (action === 'double-click') {
      if (element) {
         element.dispatchEvent(new MouseEvent('mousedown', eventOptions));
         element.dispatchEvent(new MouseEvent('mouseup', eventOptions));
         element.dispatchEvent(new MouseEvent('click', eventOptions));
         element.dispatchEvent(new MouseEvent('mousedown', eventOptions));
         element.dispatchEvent(new MouseEvent('mouseup', eventOptions));
         element.dispatchEvent(new MouseEvent('click', eventOptions));
         element.dispatchEvent(new MouseEvent('dblclick', eventOptions));
         highlightElement(element);
      }
      return `Double-clicked at (${targetX}, ${targetY})` + matchHint() + actionabilityNote(element);
   }

   if (action === 'long-press') {
      if (element) {
         element.dispatchEvent(new MouseEvent('mousedown', eventOptions));
         setTimeout(() => {
            element.dispatchEvent(new MouseEvent('mouseup', eventOptions));
         }, duration);
         highlightElement(element);
      }
      return `Long-pressed at (${targetX}, ${targetY}) for ${duration}ms` + matchHint() + actionabilityNote(element);
   }

   if (action === 'hover') {
      if (element) {
         element.dispatchEvent(new PointerEvent('pointerover', pointerOptions));
         element.dispatchEvent(new PointerEvent('pointerenter', pointerOptions));
         element.dispatchEvent(new MouseEvent('mouseover', eventOptions));
         element.dispatchEvent(new MouseEvent('mouseenter', eventOptions));
         element.dispatchEvent(new PointerEvent('pointermove', pointerOptions));
         element.dispatchEvent(new MouseEvent('mousemove', eventOptions));
         highlightElement(element);
      }
      return `Hovered at (${targetX}, ${targetY})` + matchHint() + actionabilityNote(element);
   }

   if (action === 'right-click') {
      if (element) {
         element.dispatchEvent(new MouseEvent('mousedown', rightButtonOptions));
         element.dispatchEvent(new MouseEvent('mouseup', rightButtonOptions));
         element.dispatchEvent(new MouseEvent('contextmenu', rightButtonOptions));
         highlightElement(element);
      }
      return `Right-clicked at (${targetX}, ${targetY})` + matchHint() + actionabilityNote(element);
   }

   if (action === 'scroll') {
      const scrollTarget = element || window;
      if (scrollX !== 0 || scrollY !== 0) {
         if (scrollTarget === window) {
            window.scrollBy(scrollX, scrollY);
         } else {
            scrollTarget.scrollLeft += scrollX;
            scrollTarget.scrollTop += scrollY;
         }
         return `Scrolled by (${scrollX}, ${scrollY}) pixels` + matchHint();
      }
      return 'No scroll performed (scrollX and scrollY are both 0)';
   }

   if (action === 'select_option') {
      if (!element || element.tagName !== 'SELECT') {
         throw new Error('select_option requires a <select> element');
      }
      var matchOpt = Array.from(element.options).find(function(o) {
         return o.value === value || o.text === value || o.label === value;
      });
      if (!matchOpt) {
         throw new Error('Option "' + value + '" not found. Available: ' + Array.from(element.options).map(function(o) { return o.value + ' (' + o.text + ')'; }).join(', '));
      }
      // Use the shared helper so React/Vue/Svelte controlled selects update
      // reliably (value-tracker reset + InputEvent), not just a raw assignment.
      setNativeValue(element, matchOpt.value);
      highlightElement(element);
      return 'Selected option "' + matchOpt.text + '" (value="' + matchOpt.value + '")' + matchHint() + actionabilityNote(element);
   }

   if (action === 'check' || action === 'uncheck') {
      if (!element) throw new Error(action + ' requires a checkbox or radio element');
      var wantChecked = action === 'check';
      if (Boolean(element.checked) !== wantChecked) {
         element.click();
      }
      highlightElement(element);
      return (wantChecked ? 'Checked ' : 'Unchecked ') + (selector || 'element') + matchHint() + actionabilityNote(element);
   }

   if (action === 'drag_and_drop') {
      if (!element) throw new Error('drag_and_drop requires a source selector or coordinates');
      var dropEl = targetSelector ? prepareElement(resolveElement(targetSelector)) : null;
      var dropRect = dropEl ? dropEl.getBoundingClientRect() : null;
      var dt = typeof DataTransfer === 'function' ? new DataTransfer() : undefined;
      var dragInit = { bubbles: true, cancelable: true, view: window, clientX: targetX, clientY: targetY, dataTransfer: dt };
      var dropInit = {
         bubbles: true,
         cancelable: true,
         view: window,
         clientX: dropRect ? dropRect.left + dropRect.width / 2 : targetX + (scrollX || 0),
         clientY: dropRect ? dropRect.top + dropRect.height / 2 : targetY + (scrollY || 0),
         dataTransfer: dt,
      };
      element.dispatchEvent(new PointerEvent('pointerdown', { ...pointerOptions, buttons: 1 }));
      element.dispatchEvent(new MouseEvent('mousedown', { ...eventOptions, buttons: 1 }));
      element.dispatchEvent(new DragEvent('dragstart', dragInit));
      if (dropEl) {
         dropEl.dispatchEvent(new DragEvent('dragenter', dropInit));
         dropEl.dispatchEvent(new DragEvent('dragover', dropInit));
         dropEl.dispatchEvent(new DragEvent('drop', dropInit));
         dropEl.dispatchEvent(new PointerEvent('pointerup', { ...dropInit, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
         dropEl.dispatchEvent(new MouseEvent('mouseup', dropInit));
      }
      element.dispatchEvent(new DragEvent('dragend', dropInit));
      highlightElement(element);
      if (dropEl) highlightElement(dropEl);
      return 'Dragged ' + (selector || '(' + targetX + ',' + targetY + ')') + ' to ' + (targetSelector || '(' + dropInit.clientX + ',' + dropInit.clientY + ')') + actionabilityNote(element);
   }

   throw new Error(`Unknown action: ${action}`);
})
