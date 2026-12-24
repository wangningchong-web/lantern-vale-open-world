// input.js — keyboard and mouse handling.
//
// Held keys are tracked in a set and polled each frame for movement;
// one-shot actions (interact, swing, map, pause...) are reported
// through the onAction callback so main.js can route them to the
// simulation. Mouse position is kept in screen pixels; main.js
// converts to world coordinates with the camera.

const ACTION_KEYS = {
  Enter: 'confirm',
  KeyE: 'interact',
  Space: 'swing',
  KeyM: 'map',
  Tab: 'map',
  KeyP: 'pause',
  KeyN: 'mute',
  Escape: 'escape',
};

export function createInput(canvas, { onAction, onPointer }) {
  const heldKeys = new Set();
  const mouse = { x: 0, y: 0, down: false, movedAt: 0 };

  window.addEventListener('keydown', (event) => {
    // Keep the page from scrolling or tabbing away during play.
    if (['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.code)) {
      event.preventDefault();
    }
    if (event.repeat) return;
    heldKeys.add(event.code);
    const action = ACTION_KEYS[event.code];
    if (action) onAction(action);
  });

  window.addEventListener('keyup', (event) => {
    heldKeys.delete(event.code);
  });

  // If the window loses focus, forget held keys so the player does
  // not keep walking into a lake while the player alt-tabs.
  window.addEventListener('blur', () => heldKeys.clear());

  canvas.addEventListener('mousemove', (event) => {
    mouse.x = event.clientX;
    mouse.y = event.clientY;
    mouse.movedAt = performance.now();
  });

  canvas.addEventListener('mousedown', (event) => {
    mouse.x = event.clientX;
    mouse.y = event.clientY;
    mouse.down = true;
    onPointer(event.clientX, event.clientY, event.button);
  });

  window.addEventListener('mouseup', () => {
    mouse.down = false;
  });

  // Touch support is minimal but functional: tap = click-to-move,
  // which is enough to explore on a tablet.
  canvas.addEventListener('touchstart', (event) => {
    const touch = event.changedTouches[0];
    mouse.x = touch.clientX;
    mouse.y = touch.clientY;
    onPointer(touch.clientX, touch.clientY, 0);
    event.preventDefault();
  }, { passive: false });

  return {
    mouse,
    /** Movement axis in -1..1 from WASD / arrow keys. */
    axis() {
      let x = 0;
      let y = 0;
      if (heldKeys.has('KeyA') || heldKeys.has('ArrowLeft')) x -= 1;
      if (heldKeys.has('KeyD') || heldKeys.has('ArrowRight')) x += 1;
      if (heldKeys.has('KeyW') || heldKeys.has('ArrowUp')) y -= 1;
      if (heldKeys.has('KeyS') || heldKeys.has('ArrowDown')) y += 1;
      return { axisX: x, axisY: y };
    },
    get sprint() {
      return heldKeys.has('ShiftLeft') || heldKeys.has('ShiftRight');
    },
  };
}
