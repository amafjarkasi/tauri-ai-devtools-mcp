/**
 * Swipe gesture script - handles touch/mouse swipe actions.
 * Falls back to mouse events on desktop environments. Uses proper Touch
 * objects (identifier + target + coords) when the Touch constructor is
 * available, so touch listeners receive well-formed events.
 *
 * @param {Object} params
 * @param {number} params.fromX - Starting X coordinate (required)
 * @param {number} params.fromY - Starting Y coordinate (required)
 * @param {number} params.toX - Ending X coordinate (required)
 * @param {number} params.toY - Ending Y coordinate (required)
 * @param {number} [params.duration] - Duration of swipe in ms (default 300)
 * @returns {string} A summary of the swipe gesture.
 */
(function(params) {
   const { fromX, fromY, toX, toY, duration } = params;

   if (
      typeof fromX !== 'number' || typeof fromY !== 'number' ||
      typeof toX !== 'number' || typeof toY !== 'number'
   ) {
      throw new Error('swipe requires numeric fromX, fromY, toX, and toY coordinates');
   }

   const ms = typeof duration === 'number' && duration > 0 ? duration : 300;
   const element = document.elementFromPoint(fromX, fromY) || document.body;

   // Build a proper Touch when the constructor is available, so touch listeners
   // receive well-formed Touch objects (identifier + target page/client coords).
   function makeTouch(x, y) {
      if (typeof Touch === 'function') {
         try {
            return new Touch({ identifier: 1, target: element, clientX: x, clientY: y, pageX: x, pageY: y });
         } catch (e) {
            // Some browsers require a non-empty touches list at construction; fall through.
         }
      }
      return { identifier: 1, target: element, clientX: x, clientY: y, pageX: x, pageY: y };
   }

   function simulateWithMouse() {
      const mouseDown = new MouseEvent('mousedown', { clientX: fromX, clientY: fromY, bubbles: true, cancelable: true });
      const mouseMove = new MouseEvent('mousemove', { clientX: toX, clientY: toY, bubbles: true, cancelable: true });
      const mouseUp = new MouseEvent('mouseup', { clientX: toX, clientY: toY, bubbles: true, cancelable: true });

      element.dispatchEvent(mouseDown);
      setTimeout(() => {
         element.dispatchEvent(mouseMove);
         element.dispatchEvent(mouseUp);
      }, ms);
   }

   // Check if TouchEvent is available (mobile/touch devices)
   if (typeof TouchEvent !== 'undefined') {
      try {
         const touchStart = new TouchEvent('touchstart', { touches: [makeTouch(fromX, fromY)] });
         const touchMove = new TouchEvent('touchmove', { touches: [makeTouch(toX, toY)] });
         const touchEnd = new TouchEvent('touchend', { changedTouches: [makeTouch(toX, toY)] });

         element.dispatchEvent(touchStart);
         setTimeout(() => {
            element.dispatchEvent(touchMove);
            element.dispatchEvent(touchEnd);
         }, ms);
      } catch (e) {
         // Fallback to mouse events if TouchEvent construction fails
         simulateWithMouse();
      }
   } else {
      // Use mouse events for desktop
      simulateWithMouse();
   }

   return `Swiped from (${fromX}, ${fromY}) to (${toX}, ${toY}) in ${ms}ms`;
})
